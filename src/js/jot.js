// .jot files: one plain-text (JSON) file that holds folders, pages and everything in them
const dialog = window.__TAURI__?.dialog;
const fs = window.__TAURI__?.fs;

export const JOT_VERSION = 1;

export function cleanFileName(name) {
    const cleaned = name.replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
    return cleaned || "Jotter export";
}

// folders: [{ name, icon, subfolder, collapsed, pages: [{ id, title, date, pinned, fullWidth, content }] }]
// Folders are listed in sidebar order. "subfolder: true" means the folder sits inside the folder before it.
// It is an extra field, so the file version stays 1: older Jotter versions open these files too and
// show a subfolder as a normal folder.
// Returns true when the file was saved, false when the person cancelled
export async function saveJotFile(groups, fileName) {
    const text = JSON.stringify({
        app: "jotter",
        format: "jot",
        version: JOT_VERSION,
        exportedAt: new Date().toISOString(),
        groups,
    }, null, 2);
    const name = cleanFileName(fileName) + ".jot";

    // Desktop app: ask where to save, then write the file
    if (dialog && fs) {
        const path = await dialog.save({
            defaultPath: name,
            filters: [{ name: "Jotter file", extensions: ["jot"] }],
        });
        if (!path) return false;
        await fs.writeTextFile(path, text);
        return true;
    }

    // Browser (Live Server): download the file
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return true;
}


// Asks for a .jot file and returns its text, or null when the person cancelled
export async function openJotFile() {
    // Desktop app: ask which file to open, then read it
    if (dialog && fs) {
        const picked = await dialog.open({
            multiple: false,
            filters: [{ name: "Jotter file", extensions: ["jot"] }],
        });
        if (!picked) return null;
        return fs.readTextFile(typeof picked === "string" ? picked : picked.path);
    }

    // Browser (Live Server): pick a file with a hidden input
    return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".jot";
        input.addEventListener("change", () => resolve(input.files[0] ? input.files[0].text() : null));
        input.addEventListener("cancel", () => resolve(null));
        input.click();
    });
}

// Checks the file and returns clean groups, or throws an error with a message for the person
export function parseJotFile(raw) {
    let data;
    try {
        data = JSON.parse(raw);
    } catch {
        throw new Error("This is not a valid .jot file.");
    }
    if (!data || data.format !== "jot" || !Array.isArray(data.groups)) {
        throw new Error("This is not a valid .jot file.");
    }
    if (!Number.isInteger(data.version) || data.version < 1 || data.version > JOT_VERSION) {
        throw new Error("This file was made with a newer version of Jotter. Please update Jotter and try again.");
    }

    const clean = (value, fallback, max) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : fallback);

    const folders = data.groups
        .map((group) => ({
            name: clean(group?.name, "Imported folder", 100),
            subfolder: group?.subfolder === true,
            // Only an emoji is kept as a folder icon; anything else falls back to the default icon
            icon: typeof group?.icon === "string" && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(group.icon) ? group.icon.trim().slice(0, 32) : "",
            pages: (Array.isArray(group?.pages) ? group.pages : []).map((page) => ({
                // The page's id in the app it came from (used to keep links between pages working)
                id: typeof page?.id === "string" ? page.id.slice(0, 100) : "",
                title: clean(page?.title, "Untitled", 200),
                date: /^\d{2}\.\d{2}\.\d{4}$/.test(page?.date) ? page.date : "",
                pinned: page?.pinned === true,
                fullWidth: page?.fullWidth === true,
                content: typeof page?.content === "string" ? page.content : "",
            })),
        }));

    // A subfolder with no folder before it becomes a normal folder
    if (folders[0]) folders[0].subfolder = false;

    // Empty subfolders are left out. An empty folder is kept only when one of its subfolders has pages.
    const groups = folders.filter((group, index) => {
        if (group.pages.length > 0) return true;
        if (group.subfolder) return false;
        for (let next = index + 1; next < folders.length && folders[next].subfolder; next++) {
            if (folders[next].pages.length > 0) return true;
        }
        return false;
    });

    if (groups.length === 0) throw new Error("This file does not contain any pages.");
    return groups;
}
