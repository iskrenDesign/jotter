import { editor } from "./editor.js";
import { placeMenu } from "./menus.js";
import "./tooltip.js";
import "./scrollbars.js";
import { openIconPicker } from "./icon-picker.js";
import { confirmDialog } from "./dialog.js";
import { loadIndex, saveIndex, loadPage, savePage, deletePage, ConflictError, onSaveStatus, retryFailedSaves, flushSaves } from "./storage.js";
import { saveJotFile, openJotFile, parseJotFile } from "./jot.js";
import { buildDocx, saveDocxFile } from "./docx.js";
import { checkForUpdates } from "./updater.js";
import { pageDirectory, refreshPageLinks, plainPageLinks, remapPageLinks } from "./page-link.js";
import { setupOutline, scrollToHeading } from "./outline.js";
 
// Elements
const app = document.querySelector(".app");
const sidebarPages = document.querySelector(".sidebar-pages");
const pageTemplate = document.querySelector("#page-item-template");
const groupTemplate = document.querySelector("#page-group-template");
const moveItemTemplate = document.querySelector("#move-item-template");
const pinnedTemplate = document.querySelector("#pinned-item-template");
const groupMenu = document.querySelector("#group-menu");
const pageMenu = document.querySelector("#page-menu");
const moveMenu = document.querySelector("#move-menu");
const pageTitle = document.querySelector(".page-title");
const pageFolder = document.querySelector(".page-folder");
const headerPageMenu = document.querySelector(".header-page-menu");
const pageWidthButton = document.querySelector(".header-page-width");
const searchInput = document.querySelector(".search-input");
 
// State
let activeGroup = null;  // the group whose menu is open
let activePage = null;   // the page whose menu is open
let selectedPage = null; // the page shown in the editor
let renameInHeader = false; // Rename page edits the title in the header, not in the sidebar
let hoveredItem = null;  // the page or group header under the mouse
const saveTimers = {};   // page id -> timer that saves half a second after typing stops
const typedHtml = {};    // page id -> text typed but not handed to storage yet
 
// Sidebar collapse
const narrowScreen = matchMedia("(max-width: 82rem)");
 
document.querySelectorAll(".sidebar-toggle").forEach((button) => {
    button.addEventListener("click", () => {
        app.classList.toggle("sidebar-collapsed");
    });
});
 
function fitSidebar() {
    app.classList.toggle("sidebar-collapsed", narrowScreen.matches);
}
 
narrowScreen.addEventListener("change", fitSidebar);
fitSidebar();
 
// Theme
const themeButtons = document.querySelectorAll(".theme-button");
const systemDark = matchMedia("(prefers-color-scheme: dark)");
let currentTheme = document.documentElement.dataset.theme;
 
function applyTheme(theme) {
    currentTheme = theme;
    document.documentElement.dataset.theme = theme;
    themeButtons.forEach((button) => {
        button.setAttribute("aria-pressed", button.dataset.themeChoice === theme);
    });
}
 
themeButtons.forEach((button) => {
    button.addEventListener("click", () => {
        localStorage.setItem("jotter-theme", button.dataset.themeChoice);
        applyTheme(button.dataset.themeChoice);
    });
});
 
systemDark.addEventListener("change", () => {
    if (!localStorage.getItem("jotter-theme")) applyTheme(systemDark.matches ? "dark" : "light");
});
 
applyTheme(document.documentElement.dataset.theme);
 
// Always print in the light theme
window.addEventListener("beforeprint", () => {
    document.documentElement.dataset.theme = "light";
});
 
window.addEventListener("afterprint", () => {
    document.documentElement.dataset.theme = currentTheme;
});
 
// Create pages and groups
function formatToday() {
    return new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}
 
function createPage(pageList, title = "New page", date = formatToday(), id = crypto.randomUUID()) {
    const newPage = pageTemplate.content.cloneNode(true);
    const page = newPage.querySelector(".page-item");
    page.dataset.id = id;
    page.querySelector(".page-item-title").textContent = title;
    page.querySelector(".page-item-date").textContent = date;
    pageList.append(newPage);
    return page;
}
 
// A folder, or a subfolder when parent is given. Subfolders sit in their folder's .subfolder-list,
// below the folder's own pages. Only one level: a subfolder never holds subfolders.
function createGroup(name = "New folder", icon = "", parent = null) {
    const newGroup = groupTemplate.content.cloneNode(true);
    const group = newGroup.querySelector(".page-group");
    group.querySelector(".page-group-title").textContent = name;
    setGroupIcon(group, icon);
    if (parent) {
        group.classList.add("subfolder");
        parent.querySelector(":scope > .subfolder-list").append(newGroup);
    } else {
        sidebarPages.append(newGroup);
    }
    return group;
}

function isSubfolder(group) {
    return group.classList.contains("subfolder");
}

function parentOf(group) {
    return isSubfolder(group) ? group.parentElement.closest(".page-group") : null;
}

function subfoldersOf(group) {
    return [...group.querySelectorAll(":scope > .subfolder-list > .page-group")];
}

// A folder's own pages (not the pages in its subfolders)
function ownPageList(group) {
    return group.querySelector(":scope > .page-list");
}

function ownPages(group) {
    return [...group.querySelectorAll(":scope > .page-list > .page-item")];
}

function groupName(group) {
    return group.querySelector(":scope > .page-group-header .page-group-title").textContent;
}

// "Folder / Subfolder" for a subfolder, so two subfolders with the same name are not mixed up
function folderPath(group) {
    const parent = parentOf(group);
    return parent ? `${groupName(parent)} / ${groupName(group)}` : groupName(group);
}

// Open a folder (and the folder around a subfolder) so what is inside can be seen
function expandGroup(group) {
    for (let item = group; item; item = parentOf(item)) {
        if (item.classList.contains("page-group-collapsed")) item.querySelector(":scope > .page-group-header .page-group-toggle").click();
    }
}

// Folder icon: an emoji chosen in the icon picker, or the default folder icon when there is none.
// The emoji is kept in data-icon (saved with the folder); the default icon is only hidden, not removed.
function setGroupIcon(group, icon) {
    const iconButton = group.querySelector(".page-group-icon");
    let emoji = iconButton.querySelector(".page-group-emoji");
    if (!icon) {
        delete group.dataset.icon;
        emoji?.remove();
        return;
    }
    group.dataset.icon = icon;
    if (!emoji) {
        emoji = document.createElement("span");
        emoji.className = "page-group-emoji";
        iconButton.append(emoji);
    }
    emoji.textContent = icon;
}
 
function removePageContent(page) {
    clearTimeout(saveTimers[page.dataset.id]);
    delete saveTimers[page.dataset.id];
    delete typedHtml[page.dataset.id];
    deletePage(page.dataset.id);
}
 
// Select page
async function selectPage(page) {
    document.querySelectorAll(".page-item[aria-current]").forEach((item) => item.removeAttribute("aria-current"));
    selectedPage = page;
    document.querySelectorAll(`.page-item[data-id="${page.dataset.id}"]`).forEach((item) => item.setAttribute("aria-current", "page"));
    pageTitle.textContent = page.querySelector(".page-item-title").textContent;
    showFolderName();
    headerPageMenu.hidden = false;
    showPageWidth();
    flushTypingSaves();
    const content = await loadPage(page.dataset.id);
    if (selectedPage !== page) return;
    editor.commands.setContent(content, { emitUpdate: false });
    editor.setEditable(true);
    localStorage.setItem("jotter-last-page", page.dataset.id);
}
 
// The folder of the open page, shown before the page title in the header (read-only)
function showFolderName() {
    const group = selectedPage?.closest(".page-group");
    pageFolder.textContent = group ? folderPath(group) : "";
}

// Links to other pages (js/page-link.js) find pages by id here, and open them
function pageById(id) {
    if (!id) return null;
    return document.querySelector(`.page-group .page-item[data-id="${CSS.escape(id)}"]`);
}

function pageInfo(page) {
    return {
        id: page.dataset.id,
        title: page.querySelector(".page-item-title").textContent.trim() || "Untitled",
        folder: folderPath(page.closest(".page-group")),
    };
}

pageDirectory.find = (id) => {
    const page = pageById(id);
    return page ? pageInfo(page) : null;
};
pageDirectory.all = () => [...document.querySelectorAll(".page-group .page-item")].map(pageInfo);
pageDirectory.currentId = () => selectedPage?.dataset.id ?? null;
pageDirectory.open = async (id, headingId) => {
    const page = pageById(id);
    if (!page) return;
    // A link to a section of the page that is already open: just scroll to it
    if (headingId && page === selectedPage) {
        scrollToHeading(editor, headingId);
        return;
    }
    expandGroup(page.closest(".page-group"));
    if (searchInput.value) {
        searchInput.value = "";
        searchInput.dispatchEvent(new Event("input"));
    }
    page.scrollIntoView({ block: "nearest" });
    await selectPage(page);
    // A link to a section: once the page is shown, jump to the heading (the page opens at the top when it is gone)
    if (headingId && selectedPage === page) requestAnimationFrame(() => scrollToHeading(editor, headingId, { smooth: false }));
};

// Page outline on the right edge: a line for each heading (js/outline.js)
setupOutline(editor);

function clearSelection() {
    selectedPage = null;
    pageTitle.textContent = "";
    showFolderName();
    headerPageMenu.hidden = true;
    showPageWidth();
    editor.commands.clearContent();
    editor.setEditable(false);
}
 
// Page width: compact (the default) or full width, saved with each page in data-full-width
function showPageWidth() {
    const fullWidth = selectedPage?.dataset.fullWidth === "true";
    app.classList.toggle("page-full-width", fullWidth);
    pageWidthButton.hidden = !selectedPage;
    pageWidthButton.setAttribute("aria-label", fullWidth ? "Compact page width" : "Full page width");
}

pageWidthButton.addEventListener("click", () => {
    if (!selectedPage) return;
    if (selectedPage.dataset.fullWidth === "true") delete selectedPage.dataset.fullWidth;
    else selectedPage.dataset.fullWidth = "true";
    showPageWidth(); // the sidebar watcher below saves the change
});

// Pinned pages: a copy of the page is shown in the Pinned section at the top
function originalOf(item) {
    if (!item || !item.closest(".pinned-list")) return item;
    return document.querySelector(`.page-group .page-item[data-id="${item.dataset.id}"]`);
}
 
function renderPinned() {
    const pinnedList = document.querySelector(".pinned-list");
    const pinned = [...document.querySelectorAll(".page-group .page-item[data-pinned-at]")]
        .sort((a, b) => a.dataset.pinnedAt - b.dataset.pinnedAt);
    pinnedList.replaceChildren();
    pinned.forEach((page) => {
        const copy = pinnedTemplate.content.cloneNode(true);
        const item = copy.querySelector(".page-item");
        item.dataset.id = page.dataset.id;
        item.querySelector(".page-item-title").textContent = page.querySelector(".page-item-title").textContent;
        item.querySelector(".page-item-date").textContent = page.querySelector(".page-item-date").textContent;
        if (page === selectedPage) item.setAttribute("aria-current", "page");
        pinnedList.append(copy);
    });
}
 
// The Pinned section folds up like a folder; Jotter remembers it
const pinnedSection = document.querySelector(".pinned-section");
const pinnedToggle = pinnedSection.querySelector(".pinned-toggle");

function setPinnedCollapsed(collapsed) {
    pinnedSection.classList.toggle("pinned-collapsed", collapsed);
    pinnedToggle.setAttribute("aria-expanded", !collapsed);
    pinnedToggle.setAttribute("aria-label", collapsed ? "Expand pinned pages" : "Collapse pinned pages");
    if (collapsed) localStorage.setItem("jotter-pinned-collapsed", "true");
    else localStorage.removeItem("jotter-pinned-collapsed");
}

setPinnedCollapsed(localStorage.getItem("jotter-pinned-collapsed") === "true");

function togglePin(page) {
    if (!page) return;
    if (page.dataset.pinnedAt) delete page.dataset.pinnedAt;
    else page.dataset.pinnedAt = Date.now();
    renderPinned();
}
 
// Page menu
function preparePageMenu(page, fromHeader = false) {
    activePage = page;
    renameInHeader = fromHeader;
    pageMenu.querySelector('[data-action="pin-page"] .menu-item-label').textContent =
        page.dataset.pinnedAt ? "Unpin page" : "Pin page";
    pageMenu.querySelector(".menu-item-move").hidden = document.querySelectorAll(".page-group").length < 2;
}
 
headerPageMenu.addEventListener("click", () => {
    const rect = headerPageMenu.getBoundingClientRect();
    placeMenu(pageMenu, rect.bottom + 4, rect.right, "end", rect.top - 4);
    preparePageMenu(selectedPage, true);
});
 
// New page at the top of a group
function addPage(group) {
    expandGroup(group);
    const pageList = ownPageList(group);
    const page = createPage(pageList);
    pageList.prepend(page);
    selectPage(page);
}
 
// Sidebar clicks: + new page, chevron, group ⋮, page ⋮, select page
document.addEventListener("click", (event) => {
    // Export mode: clicking a page or folder ticks it instead of opening it
    if (app.classList.contains("export-mode")) {
        if (event.target.closest(".select-box")) return;
        const row = event.target.closest(".page-group .page-item, .page-group-header");
        if (row && !event.target.closest("button:not(.group-icon-button)")) {
            row.querySelector(".select-box").click();
            return;
        }
    }
    const addPageButton = event.target.closest(".add-page-button");
        if (addPageButton) {
            addPage(addPageButton.closest(".page-group"));
        return;
    }
 
    // Click a folder's icon to choose an emoji for it
    const iconButton = event.target.closest(".group-icon-button");
    if (iconButton) {
        const group = iconButton.closest(".page-group");
        openIconPicker(iconButton, Boolean(group.dataset.icon), (emoji) => setGroupIcon(group, emoji));
        return;
    }

    if (event.target.closest(".pinned-toggle")) {
        setPinnedCollapsed(!pinnedSection.classList.contains("pinned-collapsed"));
        return;
    }

    const toggle = event.target.closest(".page-group-toggle");
    if (toggle) {
        const isExpanded = toggle.getAttribute("aria-expanded") === "true";
        toggle.setAttribute("aria-expanded", !isExpanded);
        toggle.closest(".page-group").classList.toggle("page-group-collapsed");
        return;
    }
 
    const groupMenuButton = event.target.closest(".group-menu-button");
    if (groupMenuButton) {
        const rect = groupMenuButton.getBoundingClientRect();
        placeMenu(groupMenu, rect.bottom + 4, rect.left, "start", rect.top - 4);
        activeGroup = groupMenuButton.closest(".page-group");
        // One level only: a subfolder's menu has no "New subfolder"
        addSubfolderButton.hidden = isSubfolder(activeGroup);
        return;
    }
 
    const pageMenuButton = event.target.closest(".page-item-menu");
    if (pageMenuButton) {
        const rect = pageMenuButton.getBoundingClientRect();
        placeMenu(pageMenu, rect.bottom + 4, rect.left, "start", rect.top - 4);
        preparePageMenu(originalOf(pageMenuButton.closest(".page-item")));
        return;
    }
 
    const unpinButton = event.target.closest(".unpin-button");
    if (unpinButton) {
        togglePin(originalOf(unpinButton.closest(".page-item")));
        return;
    }
 
    const page = event.target.closest(".page-item");
    if (page) {
        selectPage(originalOf(page));
        if (narrowScreen.matches) app.classList.add("sidebar-collapsed");
    }
});
 
// Rename
function startRename(title) {
    title.contentEditable = "true";
    title.focus();
    document.getSelection().selectAllChildren(title);
}
 
const pinPageButton = pageMenu.querySelector('[data-action="pin-page"]');
 
pinPageButton.addEventListener("click", () => {
    pageMenu.hidePopover();
    togglePin(activePage);
});
 
const renamePageButton = pageMenu.querySelector('[data-action="rename-page"]');
 
renamePageButton.addEventListener("click", () => {
    pageMenu.hidePopover();
 
    // Opened from the header (or with Ctrl+R): rename the title in the header
    if (renameInHeader && activePage === selectedPage) {
        startRename(pageTitle);
        return;
    }
 
    expandGroup(activePage.closest(".page-group"));
    startRename(activePage.querySelector(".page-item-title"));
});
 
const renameGroupButton = groupMenu.querySelector('[data-action="rename-group"]');
 
renameGroupButton.addEventListener("click", () => {
    groupMenu.hidePopover();
    startRename(activeGroup.querySelector(":scope > .page-group-header .page-group-title"));
});
 
// Finish renaming: Enter or click elsewhere
document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.matches(".page-item-title, .page-group-title, .page-title")) {
        event.preventDefault();
        event.target.blur();
    }
    // Escape cancels renaming in the header
    if (event.key === "Escape" && event.target.matches(".page-title") && selectedPage) {
        event.target.textContent = selectedPage.querySelector(".page-item-title").textContent;
        event.target.blur();
    }
});
 
document.addEventListener("focusout", (event) => {
    if (event.target.matches(".page-item-title, .page-group-title")) {
        event.target.contentEditable = "false";
        event.target.scrollLeft = 0;
        if (selectedPage && selectedPage.contains(event.target)) pageTitle.textContent = event.target.textContent;
        renderPinned();
    }
});
 
// Finish renaming in the header: the new name goes to the sidebar too
document.addEventListener("focusout", (event) => {
    if (!event.target.matches(".page-title")) return;
    event.target.contentEditable = "false";
    event.target.scrollLeft = 0;
    if (!selectedPage) return;
    const sidebarTitle = selectedPage.querySelector(".page-item-title");
    const name = event.target.textContent.trim();
    if (name) sidebarTitle.textContent = name; // an empty name keeps the old one
    event.target.textContent = sidebarTitle.textContent;
    renderPinned();
});
 
// Add new folder/group
const addGroupButton = groupMenu.querySelector('[data-action="add-group"]');
 
addGroupButton.addEventListener("click", () => {
    groupMenu.hidePopover();
    const group = createGroup();
    startRename(group.querySelector(".page-group-title"));
});
 
// Add a subfolder at the end of the folder's subfolders
const addSubfolderButton = groupMenu.querySelector('[data-action="add-subfolder"]');

addSubfolderButton.addEventListener("click", () => {
    groupMenu.hidePopover();
    if (!activeGroup || isSubfolder(activeGroup)) return;
    expandGroup(activeGroup);
    const subfolder = createGroup("New subfolder", "", activeGroup);
    subfolder.scrollIntoView({ block: "nearest" });
    startRename(subfolder.querySelector(".page-group-title"));
});

// "1 page", "3 pages"
function countOf(count, one, many) {
    return `${count} ${count === 1 ? one : many}`;
}

// Delete folder/group. The warning says how much is inside, so nothing is deleted by surprise.
const deleteGroupButton = groupMenu.querySelector('[data-action="delete-group"]');
 
deleteGroupButton.addEventListener("click", async () => {
    const group = activeGroup;
    if (!isSubfolder(group) && allGroups().length === 1) return; // the last folder stays
    groupMenu.hidePopover();
    const pages = group.querySelectorAll(".page-item"); // its own pages and the pages in its subfolders
    const subfolders = subfoldersOf(group).length;
 
    if (pages.length > 0 || subfolders > 0) {
        const kind = isSubfolder(group) ? "subfolder" : "folder";
        const inside = [subfolders && countOf(subfolders, "subfolder", "subfolders"), pages.length && countOf(pages.length, "page", "pages")].filter(Boolean);
        const confirmed = await confirmDialog({
            title: `Delete this ${kind}?`,
            message: `"${groupName(group)}" has ${inside.join(" and ")} inside. Deleting it permanently deletes all of them. This action cannot be undone!`,
            cancelLabel: `Keep ${kind}`,
            confirmLabel: `Delete ${kind}`,
        });
        if (!confirmed) return;
    }
 
    if (group.contains(selectedPage)) clearSelection();
    pages.forEach(removePageContent);
    group.remove();
    renderPinned();
});
 
// Delete page
const deletePageButton = pageMenu.querySelector('[data-action="delete-page"]');
 
deletePageButton.addEventListener("click", async () => {
    pageMenu.hidePopover();
    const page = activePage;
 
    const confirmed = await confirmDialog({
        title: "Delete this page?",
        message: "This will permanently delete the page and all of its contents. This action cannot be undone!",
        cancelLabel: "Keep page",
        confirmLabel: "Delete page",
    });
    if (!confirmed) return;
 
    if (page === selectedPage) clearSelection();
    removePageContent(page);
    page.remove();
    renderPinned();
});
 
// Duplicate: the copy gets " (Copy)" after its name and today's date
async function copyPage(page, pageList) {
    const id = crypto.randomUUID();
    const title = `${page.querySelector(".page-item-title").textContent} (Copy)`;
    try {
        await savePage(id, await loadPage(page.dataset.id));
    } catch {
        // Retried in the background; the copy is still added to the sidebar
    }
    const copy = createPage(pageList, title, undefined, id);
    if (page.dataset.fullWidth) copy.dataset.fullWidth = page.dataset.fullWidth;
    return copy;
}

async function duplicatePage(page) {
    if (!page) return;
    flushTypingSaves(); // copy what was just typed too
    const copy = await copyPage(page, page.closest(".page-list"));
    page.after(copy);
    selectPage(copy);
    copy.scrollIntoView({ block: "nearest" });
}

// The copy sits right after the folder and holds copies of its pages and subfolders
async function duplicateGroup(group) {
    if (!group) return;
    flushTypingSaves();
    const copy = createGroup(`${groupName(group)} (Copy)`, group.dataset.icon, parentOf(group));
    group.after(copy);
    for (const page of ownPages(group)) {
        await copyPage(page, ownPageList(copy));
    }
    for (const subfolder of subfoldersOf(group)) {
        const subfolderCopy = createGroup(groupName(subfolder), subfolder.dataset.icon, copy);
        for (const page of ownPages(subfolder)) {
            await copyPage(page, ownPageList(subfolderCopy));
        }
    }
    copy.scrollIntoView({ block: "nearest" });
}

const duplicatePageButton = pageMenu.querySelector('[data-action="duplicate-page"]');

duplicatePageButton.addEventListener("click", () => {
    pageMenu.hidePopover();
    duplicatePage(activePage);
});

const duplicateGroupButton = groupMenu.querySelector('[data-action="duplicate-group"]');

duplicateGroupButton.addEventListener("click", () => {
    groupMenu.hidePopover();
    duplicateGroup(activeGroup);
});

// Move page to group
const movePageButton = pageMenu.querySelector('[data-action="move-page"]');
 
movePageButton.addEventListener("click", () => {
    const itemRect = movePageButton.getBoundingClientRect();
    const menuRect = pageMenu.getBoundingClientRect();
    if (menuRect.right + 4 + menuRect.width <= window.innerWidth) {
        placeMenu(moveMenu, itemRect.top, menuRect.right + 4, "start", itemRect.bottom);
    } else {
        placeMenu(moveMenu, itemRect.top, menuRect.left - 4, "end", itemRect.bottom);
    }
 
    // Two sections, as in Figma: "Folder" and "Subfolder" (shown as "Folder / Subfolder")
    moveMenu.replaceChildren();
    const currentGroup = activePage.closest(".page-group");
    const folders = allGroups().filter((group) => group !== currentGroup);
    const subfolders = allGroups().flatMap(subfoldersOf).filter((group) => group !== currentGroup);
 
    function addSection(title, groups, labelOf) {
        if (!groups.length) return;
        if (moveMenu.childElementCount) {
            const divider = document.createElement("div");
            divider.className = "move-menu-divider";
            moveMenu.append(divider);
        }
        const label = document.createElement("span");
        label.className = "move-menu-label";
        label.textContent = title;
        moveMenu.append(label);
        groups.forEach((group) => {
            const item = moveItemTemplate.content.cloneNode(true);
            item.querySelector(".menu-item-label").textContent = labelOf(group);
            item.querySelector(".menu-item").addEventListener("click", () => {
                ownPageList(group).append(activePage);
                pageMenu.hidePopover();
            });
            moveMenu.append(item);
        });
    }
 
    addSection("Folder", folders, groupName);
    addSection("Subfolder", subfolders, folderPath);
    moveMenu.scrollTop = 0;
});
 
// Search
searchInput.addEventListener("input", () => {
    const keyword = searchInput.value.trim().toLowerCase();
    document.querySelectorAll(".page-item").forEach((page) => {
        const title = page.querySelector(".page-item-title").textContent.toLowerCase();
        page.hidden = !title.includes(keyword);
    });
});
 
// Export as .jot: tick groups and pages, then save them as one file
const exportMenu = document.querySelector("#export-menu");
const exportButton = document.querySelector(".export-button");
const exportCancelButton = document.querySelector(".export-cancel");
 
function pageBoxes(group) {
    return [...group.querySelectorAll(".page-item .select-box")];
}
 
// A folder box is ticked when all its pages are ticked, and half-ticked when only some are
function updateGroupBox(group) {
    const boxes = pageBoxes(group);
    const ticked = boxes.filter((box) => box.checked).length;
    const groupBox = group.querySelector(".page-group-header .select-box");
    groupBox.checked = boxes.length > 0 && ticked === boxes.length;
    groupBox.indeterminate = ticked > 0 && ticked < boxes.length;
}
 
// Ticking a folder ticks its subfolders too, so a folder and its subfolders are updated together
function updateFolderBoxes(group) {
    const folder = parentOf(group) || group;
    [folder, ...subfoldersOf(folder)].forEach(updateGroupBox);
}
 
// "Select all" is ticked when every page is ticked, and half-ticked when only some are
const selectAllBox = document.querySelector(".select-all-box");
 
function updateSelectAll() {
    const boxes = [...document.querySelectorAll(".page-group .page-item .select-box")];
    const ticked = boxes.filter((box) => box.checked).length;
    selectAllBox.checked = boxes.length > 0 && ticked === boxes.length;
    selectAllBox.indeterminate = ticked > 0 && ticked < boxes.length;
}
 
// Ticking "Select all" ticks every folder and page; unticking it clears them all
selectAllBox.addEventListener("change", () => {
    document.querySelectorAll(".page-group").forEach((group) => {
        pageBoxes(group).forEach((box) => (box.checked = selectAllBox.checked));
        updateGroupBox(group);
    });
    updateExportButton();
});
 
function updateExportButton() {
    exportButton.hidden = !document.querySelector(".page-group .page-item .select-box:checked");
}
 
sidebarPages.addEventListener("change", (event) => {
    const box = event.target.closest(".select-box");
    if (!box) return;
    const group = box.closest(".page-group");
    if (box.closest(".page-group-header")) pageBoxes(group).forEach((pageBox) => (pageBox.checked = box.checked));
    updateFolderBoxes(group);
    updateExportButton();
    updateSelectAll();
});
 
// item is a page (ticks that page) or a folder (ticks all of its pages, subfolders included)
function startExport(item) {
    document.querySelectorAll(".select-box").forEach((box) => {
        box.checked = false;
        box.indeterminate = false;
    });
    const group = item.closest(".page-group");
    if (item.matches(".page-group")) pageBoxes(group).forEach((box) => (box.checked = true));
    else item.querySelector(".select-box").checked = true;
    updateFolderBoxes(group);
    updateExportButton();
    updateSelectAll();
    app.classList.remove("sidebar-collapsed");
    app.classList.add("export-mode");
}
 
function cancelExport() {
    app.classList.remove("export-mode");
}
 
// The ticked pages of one folder (not of its subfolders), ready for the .jot file
async function tickedPages(group) {
    const pages = [];
    for (const page of ownPages(group)) {
        if (!page.querySelector(".select-box").checked) continue;
        pages.push({
            id: page.dataset.id, // lets links between the exported pages keep working after import
            title: page.querySelector(".page-item-title").textContent,
            date: page.querySelector(".page-item-date").textContent,
            pinned: Boolean(page.dataset.pinnedAt),
            fullWidth: page.dataset.fullWidth === "true" || undefined, // left out for compact pages
            // The open page may have changes that are not saved yet
            content: page === selectedPage ? editor.getHTML() : await loadPage(page.dataset.id),
        });
    }
    return pages;
}
 
function folderData(group, pages) {
    return {
        name: groupName(group),
        icon: group.dataset.icon || undefined,
        // A subfolder belongs to the folder before it in the file. Older Jotter versions skip this
        // and show the subfolder as a normal folder, so no page is lost.
        subfolder: isSubfolder(group) || undefined,
        collapsed: group.classList.contains("page-group-collapsed"),
        pages,
    };
}
 
async function exportSelection() {
    const groups = [];
    for (const folder of allGroups()) {
        const pages = await tickedPages(folder);
        const subfolders = [];
        for (const subfolder of subfoldersOf(folder)) {
            const subfolderPages = await tickedPages(subfolder);
            if (subfolderPages.length > 0) subfolders.push(folderData(subfolder, subfolderPages));
        }
        // A folder is kept (even with no ticked pages of its own) when one of its subfolders has ticked pages
        if (pages.length > 0 || subfolders.length > 0) groups.push(folderData(folder, pages), ...subfolders);
    }
    if (groups.length === 0) return;
 
    let fileName = "Jotter export";
    const withPages = groups.filter((group) => group.pages.length > 0);
    const folders = groups.filter((group) => !group.subfolder);
    if (withPages.length === 1) fileName = withPages[0].pages.length === 1 ? withPages[0].pages[0].title : withPages[0].name;
    else if (folders.length === 1) fileName = folders[0].name;
 
    try {
        if (await saveJotFile(groups, fileName)) cancelExport();
    } catch (error) {
        console.error(error);
        alert(`The file could not be saved.\n\n${error}`);
    }
}
 
// Export as PDF: show the page in the editor, then open the print window ("Save as PDF" is there)
async function exportPdf(page) {
    // Reloading the open page could drop changes that are not saved yet, so only switch when needed
    if (page !== selectedPage) await selectPage(page);
 
    // Wait until the page and its images are drawn
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.all([...document.querySelectorAll(".tiptap img")].map((image) => image.decode().catch(() => {})));
 
    // The print window suggests the page title as the file name
    const previousTitle = document.title;
    document.title = page.querySelector(".page-item-title").textContent.trim() || "Jotter";
    window.addEventListener("afterprint", () => { document.title = previousTitle; }, { once: true });
    window.print();
}
 
// Export as Word: build a .docx file from the page and save it
async function exportWord(page) {
    const title = page.querySelector(".page-item-title").textContent.trim() || "Untitled";
    try {
        // The open page may have changes that are not saved yet
        const html = page === selectedPage ? editor.getHTML() : await loadPage(page.dataset.id);
        // Links to other pages become the plain page name
        await saveDocxFile(await buildDocx(plainPageLinks(html)), title);
    } catch (error) {
        console.error(error);
        alert(`The Word file could not be created.\n\n${error}`);
    }
}
 
const exportPageButton = pageMenu.querySelector('[data-action="export-page"]');
 
exportPageButton.addEventListener("click", () => {
    const itemRect = exportPageButton.getBoundingClientRect();
    const menuRect = pageMenu.getBoundingClientRect();
    if (menuRect.right + 4 + menuRect.width <= window.innerWidth) {
        placeMenu(exportMenu, itemRect.top, menuRect.right + 4, "start", itemRect.bottom);
    } else {
        placeMenu(exportMenu, itemRect.top, menuRect.left - 4, "end", itemRect.bottom);
    }
});
 
exportMenu.addEventListener("click", (event) => {
    const item = event.target.closest("[data-export]");
    if (!item || item.disabled) return;
    pageMenu.hidePopover();
    if (item.dataset.export === "jot") startExport(activePage);
    if (item.dataset.export === "pdf") exportPdf(activePage);
    if (item.dataset.export === "word") exportWord(activePage);
});
 
const exportGroupButton = groupMenu.querySelector('[data-action="export-group"]');
 
exportGroupButton.addEventListener("click", () => {
    groupMenu.hidePopover();
    startExport(activeGroup);
});
 
exportButton.addEventListener("click", exportSelection);
exportCancelButton.addEventListener("click", cancelExport);
 
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancelExport();
});
 
// Support heart in the sidebar footer: opens Ko-fi in the system browser
const supportButton = document.querySelector(".support-button");
supportButton.addEventListener("click", () => {
    const url = supportButton.dataset.url;
    const opener = window.__TAURI__?.opener;
    if (opener) opener.openUrl(url).catch((error) => console.error("Could not open Ko-fi:", error));
    else window.open(url, "_blank", "noopener");
});

// Import a .jot file: its folders are added at the top, right below Pinned
const importMenu = document.querySelector("#import-menu");
const importMenuButton = document.querySelector(".footer-menu-button");
const importJotButton = importMenu.querySelector('[data-action="import-jot"]');
 
// The menu opens upwards, with its right edge lined up with the button
importMenuButton.addEventListener("click", () => {
    const rect = importMenuButton.getBoundingClientRect();
    importMenu.style.top = "auto";
    importMenu.style.left = "auto";
    importMenu.style.bottom = window.innerHeight - rect.top + 4 + "px";
    importMenu.style.right = window.innerWidth - rect.right + "px";
});
 
importMenu.addEventListener("toggle", (event) => {
    importMenuButton.classList.toggle("is-open", event.newState === "open");
});
 
async function importJot() {
    let groups;
    try {
        const text = await openJotFile();
        if (text === null) return;
        groups = parseJotFile(text);
    } catch (error) {
        console.error(error);
        alert(`The file could not be imported.\n\n${error.message || error}`);
        return;
    }
 
    // Every folder and page gets a new id, so nothing can clash with what you already have.
    // Links between the imported pages are pointed at the new ids.
    const newIds = new Map();
    groups.forEach((groupData) => groupData.pages.forEach((pageData) => {
        pageData.newId = crypto.randomUUID();
        if (pageData.id) newIds.set(pageData.id, pageData.newId);
    }));
    let anchor = document.querySelector(".pinned-section");
    let folder = null; // the last folder added: subfolders go inside it
    let firstPage = null;
    let pinOrder = 0;
    for (const groupData of groups) {
        let group;
        if (groupData.subfolder && folder) {
            group = createGroup(groupData.name, groupData.icon, folder);
        } else {
            group = createGroup(groupData.name, groupData.icon);
            anchor.after(group);
            anchor = group;
            folder = group;
        }
        for (const pageData of groupData.pages) {
            const id = pageData.newId;
            const page = createPage(ownPageList(group), pageData.title, pageData.date || undefined, id);
            await savePage(id, remapPageLinks(pageData.content, newIds));
            if (pageData.pinned) page.dataset.pinnedAt = Date.now() + pinOrder++;
            if (pageData.fullWidth) page.dataset.fullWidth = "true";
            firstPage ??= page;
        }
    }
 
    renderPinned();
    selectPage(firstPage);
    firstPage.scrollIntoView({ block: "nearest" });
}
 
importJotButton.addEventListener("click", () => {
    importMenu.hidePopover();
    importJot();
});
 
const checkUpdatesButton = importMenu.querySelector('[data-action="check-updates"]');
 
checkUpdatesButton.addEventListener("click", () => {
    importMenu.hidePopover();
    checkForUpdates({ manual: true });
});
 
// Keyboard shortcuts
document.addEventListener("mouseover", (event) => {
    hoveredItem = event.target.closest(".page-item, .page-group-header, .page-title");
});
 
document.addEventListener("keydown", (event) => {
    if (!event.ctrlKey) return;
    const key = event.key.toLowerCase();
 
    // Ctrl+R would reload the app window, so always block it
    if (key === "r") event.preventDefault();
 
    // Ctrl+N: new page, Ctrl+Shift+N: new group (these work while typing too)
    if (key === "n") {
        event.preventDefault();
        if (event.shiftKey) addGroupButton.click();
        else addPage(selectedPage?.closest(".page-group") || document.querySelector(".page-group"));
        return;
    }
 
    // Ctrl+Shift+P: pin or unpin (works while typing too)
    if (key === "p" && event.shiftKey) {
        event.preventDefault();
        const hovered = hoveredItem?.matches(".page-item") ? hoveredItem : null;
        togglePin(originalOf(event.target.isContentEditable ? selectedPage : hovered || selectedPage));
        return;
    }
 
    // Ctrl+Shift+D: duplicate the page or folder under the mouse, or the open page.
    // While typing it always duplicates the open page.
    if (key === "d" && event.shiftKey) {
        event.preventDefault();
        const typing = event.target.isContentEditable || event.target.matches("input");
        const target = typing ? selectedPage : hoveredItem || selectedPage;
        if (!target) return;
        if (target.matches(".page-group-header")) duplicateGroup(target.closest(".page-group"));
        else duplicatePage(target.matches(".page-title") ? selectedPage : originalOf(target));
        return;
    }

    // Ctrl+R while typing in the page: rename the page in the header
    if (key === "r" && !event.shiftKey && selectedPage && event.target.closest(".tiptap")) {
        event.preventDefault();
        activePage = selectedPage;
        renameInHeader = true;
        renamePageButton.click();
        return;
    }
 
    if (event.target.isContentEditable || event.target.matches("input")) return;
 
    const target = hoveredItem || selectedPage;
    if (!target || (key !== "r" && key !== "d")) return;
    event.preventDefault();
 
    if (target.matches(".page-item, .page-title")) {
        // Pointing at a sidebar page: act on it in the sidebar. Pointing at the header
        // title, or at nothing: act on the open page in the header.
        renameInHeader = !target.matches(".page-item") || !hoveredItem;
        activePage = renameInHeader ? selectedPage : originalOf(target);
        if (!activePage) return;
        if (key === "r") renamePageButton.click();
        if (key === "d") deletePageButton.click();
    } else {
        activeGroup = target.closest(".page-group");
        if (key === "r") renameGroupButton.click();
        if (key === "d") deleteGroupButton.click();
    }
});
 
// Save and load the sidebar
function updateEmptyState() {
    app.classList.toggle("no-pages", !document.querySelector(".page-item"));
}
 
function saveData() {
    updateEmptyState();
    const data = [];
    document.querySelectorAll(".page-group").forEach((group) => {
        const pages = [];
        ownPages(group).forEach((page) => {
            pages.push({
                id: page.dataset.id,
                title: page.querySelector(".page-item-title").textContent,
                date: page.querySelector(".page-item-date").textContent,
                pinnedAt: Number(page.dataset.pinnedAt) || 0,
                fullWidth: page.dataset.fullWidth === "true" || undefined, // left out for compact pages
            });
        });
        data.push({
            name: groupName(group),
            icon: group.dataset.icon || undefined, // left out of the file when the folder uses the default icon
            // Folders are saved in sidebar order; a subfolder belongs to the folder before it
            subfolder: isSubfolder(group) || undefined,
            collapsed: group.classList.contains("page-group-collapsed"),
            pages: pages,
        });
    });
    saveIndex(data).catch(() => {}); // a failed save shows in the header and is retried
}
 
async function loadData() {
    const saved = await loadIndex();
    if (saved) {
        let folder = null; // the last folder: subfolders go inside it
        saved.forEach((groupData) => {
            const inside = groupData.subfolder === true && folder;
            const group = createGroup(groupData.name, typeof groupData.icon === "string" ? groupData.icon : "", inside ? folder : null);
            if (!inside) folder = group;
            if (groupData.collapsed) {
                group.classList.add("page-group-collapsed");
                group.querySelector(".page-group-toggle").setAttribute("aria-expanded", "false");
            }
            groupData.pages.forEach((pageData) => {
                const page = createPage(ownPageList(group), pageData.title, pageData.date, pageData.id);
                if (pageData.pinnedAt) page.dataset.pinnedAt = pageData.pinnedAt;
                if (pageData.fullWidth === true) page.dataset.fullWidth = "true";
            });
        });
    }
    if (!document.querySelector(".page-group")) createGroup();
}
 
await loadData();
renderPinned();
updateEmptyState();
 
// Reopen the last page, or the first one
const lastPageId = localStorage.getItem("jotter-last-page");
const startPage = document.querySelector(`.page-group .page-item[data-id="${lastPageId}"]`) || document.querySelector(".page-group .page-item");
if (startPage) selectPage(startPage);
 
// When the sidebar changes (a folder is renamed, a page is moved): save it and update the folder name in the header
new MutationObserver(() => {
    saveData();
    showFolderName();
    refreshPageLinks(); // links to other pages show the new name, or "Page deleted"
}).observe(sidebarPages, { childList: true, subtree: true, characterData: true, attributes: true });
 
// Save page content, half a second after typing stops
function saveTyping(id) {
    clearTimeout(saveTimers[id]);
    delete saveTimers[id];
    const html = typedHtml[id];
    delete typedHtml[id];
    savePage(id, html).catch((error) => {
        if (error instanceof ConflictError) keepConflictCopy(id, error.text);
        // Other errors show in the header and are retried
    });
}
 
// Save everything typed so far right now (before switching pages or closing)
function flushTypingSaves() {
    Object.keys(saveTimers).forEach(saveTyping);
}
 
editor.on("update", () => {
    if (!selectedPage) return;
    const id = selectedPage.dataset.id;
    typedHtml[id] = editor.getHTML();
    clearTimeout(saveTimers[id]);
    saveTimers[id] = setTimeout(() => saveTyping(id), 500);
});
 
// The page was changed outside Jotter (another computer, through Dropbox for example).
// Keep that version, and save this one next to it as "Title (conflict copy)".
async function keepConflictCopy(id, text) {
    const original = document.querySelector(`.page-group .page-item[data-id="${id}"]`);
    if (!original) return;
    const isOpen = selectedPage?.dataset.id === id;
    if (isOpen) {
        clearTimeout(saveTimers[id]);
        delete saveTimers[id];
        delete typedHtml[id];
    }
    const html = isOpen ? editor.getHTML() : text;
    const title = `${original.querySelector(".page-item-title").textContent} (conflict copy)`;
    const copyId = crypto.randomUUID();
    try {
        await savePage(copyId, html);
    } catch {
        // Retried in the background; the copy is still added to the sidebar
    }
    const copy = createPage(original.closest(".page-list"), title, undefined, copyId);
    if (original.dataset.fullWidth) copy.dataset.fullWidth = original.dataset.fullWidth;
    original.after(copy);
    if (isOpen) await selectPage(copy);
    alert(`"${original.querySelector(".page-item-title").textContent}" was changed outside Jotter, for example on another computer.\n\nBoth versions are kept. Your version is saved as "${title}".`);
}
 
// Save status in the page header: Saved, Saving..., or Not saved + Retry
const saveStatus = document.querySelector(".save-status");
const saveStatusText = saveStatus.querySelector(".save-status-text");
const saveStatusRetry = saveStatus.querySelector(".save-status-retry");
const saveStatusLabels = { saving: "Saving…", saved: "Saved", error: "Not saved" };
let savingTimer = null;
 
function showSaveStatus(status, error) {
    saveStatus.hidden = false;
    saveStatus.dataset.status = status;
    saveStatusText.textContent = saveStatusLabels[status];
    saveStatusRetry.hidden = status !== "error";
    saveStatus.title = error ? `Jotter keeps trying to save.\n${error}` : "";
}
 
onSaveStatus((status, error) => {
    clearTimeout(savingTimer);
    // Most saves take a few milliseconds: only show "Saving…" when one is slow, so it does not flicker
    if (status === "saving") savingTimer = setTimeout(() => showSaveStatus(status), 400);
    else showSaveStatus(status, error);
});
 
saveStatusRetry.addEventListener("click", retryFailedSaves);
 
// Closing the app: finish saving first. If that fails, ask before closing.
const appWindow = window.__TAURI__?.window?.getCurrentWindow();
let closing = false;
 
appWindow?.onCloseRequested(async (event) => {
    if (closing) return;
    event.preventDefault();
    flushTypingSaves();
    if (!(await flushSaves())) {
        const closeAnyway = await confirmDialog({
            title: "Some changes are not saved",
            message: "Jotter could not save your latest changes. If you close now, they will be lost. Try Retry first, or copy the text somewhere safe.",
            cancelLabel: "Keep Jotter open",
            confirmLabel: "Close anyway",
        });
        if (!closeAnyway) return;
    }
    closing = true;
    await appWindow.destroy();
});
 
// Drag and drop: reorder folders, nest a folder inside another one (or take a subfolder out),
// and reorder pages inside a folder or move them to another one
// (mouse, pen and touch use the same code). The sidebar order is the saved order; page dates are only labels.
const dropLine = document.createElement("div");
dropLine.className = "drop-line";
dropLine.hidden = true;
document.body.append(dropLine);
 
const dropBox = document.createElement("div");
dropBox.className = "drop-box";
dropBox.hidden = true;
document.body.append(dropBox);
 
let pending = null; // pointer is down on a group header or a page, drag has not started yet
let drag = null;    // something is being dragged
 
function allGroups() {
    return [...sidebarPages.querySelectorAll(":scope > .page-group")];
}
 
function otherGroups(group) {
    return allGroups().filter((item) => item !== group);
}
 
sidebarPages.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if (app.classList.contains("export-mode")) return;
    if (event.target.closest("button, [contenteditable='true']")) return;
 
    const page = event.target.closest(".page-item");
    const header = event.target.closest(".page-group-header");
    let item = null;
    if (page) {
        if (!page.closest(".pinned-list")) item = page; // pinned copies cannot be dragged
    } else if (header) {
        item = header.closest(".page-group");
    }
    if (!item) return;
    if (item.matches(".page-group") && sidebarPages.querySelectorAll(".page-group").length < 2) return; // one folder: nothing to reorder
 
    pending = {
        item,
        kind: item.matches(".page-item") ? "page" : "group",
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        x: event.clientX,
        y: event.clientY,
        touch: event.pointerType === "touch",
        timer: null,
    };
    // Touch: hold for 300 ms to start dragging, so normal scrolling still works
    if (pending.touch) pending.timer = setTimeout(() => pending && beginDrag(), 300);
});
 
function beginDrag() {
    const { item, kind, id, x, y, timer } = pending;
    clearTimeout(timer);
    pending = null;
 
    const rect = item.getBoundingClientRect();
    const ghost = item.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.width = rect.width + "px";
    app.append(ghost);
 
    item.classList.add("is-dragging");
    document.body.classList.add("is-dragging-group");
    document.getSelection().removeAllRanges();
    try { sidebarPages.setPointerCapture(id); } catch {}
 
    drag = { item, kind, ghost, offsetX: x - rect.left, offsetY: y - rect.top, before: null, target: null, list: null, place: null };
}
 
function showDropLine(y, left, width) {
    dropLine.style.top = y - 1 + "px";
    dropLine.style.left = left + "px";
    dropLine.style.width = width + "px";
    dropLine.hidden = false;
}

function showDropBox(rect) {
    dropBox.style.top = rect.top - 4 + "px";
    dropBox.style.left = rect.left - 4 + "px";
    dropBox.style.width = rect.width + 8 + "px";
    dropBox.style.height = rect.height + 8 + "px";
    dropBox.hidden = false;
}

function headerRect(group) {
    return group.querySelector(":scope > .page-group-header").getBoundingClientRect();
}

// A folder's name and its own pages, without its subfolders
function ownArea(group) {
    const header = headerRect(group);
    const list = ownPageList(group).getBoundingClientRect();
    const bottom = list.height ? list.bottom : header.bottom; // a closed folder hides its pages
    return { top: header.top, left: header.left, width: header.width, height: bottom - header.top };
}

// Dragging a folder or a subfolder. Where it lands (drag.place):
// "inside": over the lower part of a folder's name, it becomes that folder's last subfolder
// "subfolder": between the subfolders of an open folder
// "folder": between folders, at the top level (a subfolder dragged here stops being a subfolder)
// A folder that has subfolders cannot go inside another one: only one level of nesting.
function moveGroupDrag(item, y, area) {
    drag.place = null;
    drag.before = null;
    drag.target = null;
    dropLine.hidden = true;
    dropBox.hidden = true;

    const folders = otherGroups(item);
    if (!folders.length) return;
    const canNest = subfoldersOf(item).length === 0;

    if (canNest) {
        const over = folders.find((group) => {
            const header = headerRect(group);
            return y >= header.top + header.height * 0.3 && y < header.bottom;
        });
        if (over) {
            if (over === parentOf(item)) return; // already inside it
            drag.place = "inside";
            drag.target = over;
            showDropBox(headerRect(over));
            return;
        }

        for (const folder of folders) {
            if (folder.classList.contains("page-group-collapsed")) continue;
            const subfolders = subfoldersOf(folder).filter((group) => group !== item);
            if (!subfolders.length) continue;
            const first = subfolders[0].getBoundingClientRect();
            const last = subfolders.at(-1).getBoundingClientRect();
            if (y < first.top - 8 || y > last.bottom + 4) continue;
            drag.place = "subfolder";
            drag.target = folder;
            drag.before = subfolders.find((group) => {
                const header = headerRect(group);
                return y < header.top + header.height / 2;
            }) || null;
            const left = headerRect(subfolders[0]).left;
            const lineY = drag.before ? drag.before.getBoundingClientRect().top : last.bottom;
            showDropLine(lineY, left, area.right - 8 - left);
            return;
        }
    }

    // Between folders: above the top part of a folder's name = drop before it, otherwise after the last one
    drag.place = "folder";
    drag.before = folders.find((group) => {
        const header = headerRect(group);
        return y < header.top + header.height * (canNest ? 0.3 : 0.5);
    }) || null;
    const lineY = drag.before
        ? drag.before.getBoundingClientRect().top - 8
        : folders.at(-1).getBoundingClientRect().bottom + 8;
    showDropLine(lineY, area.left + 8, area.width - 16);
}

function moveDrag(x, y) {
    const { item, kind, ghost, offsetX, offsetY } = drag;
    ghost.style.left = x - offsetX + "px";
    ghost.style.top = y - offsetY + "px";
 
    // Scroll the sidebar when the pointer is near its top or bottom edge
    const area = sidebarPages.getBoundingClientRect();
    if (y < area.top + 40) sidebarPages.scrollTop -= 12;
    if (y > area.bottom - 40) sidebarPages.scrollTop += 12;
 
    if (kind === "group") {
        moveGroupDrag(item, y, area);
    } else {
        // The folder under the pointer: a subfolder first, then a folder
        // (the 8px margin covers the gap between folders)
        const subfolder = [...sidebarPages.querySelectorAll(".subfolder")].find((group) => {
            if (!group.getClientRects().length) return false; // inside a closed folder
            const rect = group.getBoundingClientRect();
            return y > rect.top && y < rect.bottom;
        });
        const group = subfolder || allGroups().find((group) => {
            const rect = group.getBoundingClientRect();
            return y > rect.top - 8 && y < rect.bottom + 8;
        }) || null;
        drag.target = null;
        drag.list = null;
        drag.before = null;
        dropLine.hidden = true;
        dropBox.hidden = true;
        if (!group) return;

        // Pages a drop can land next to: shown, and not the one being dragged
        const pages = ownPages(group).filter((page) => page !== item && !page.hidden);
        const header = group.querySelector(":scope > .page-group-header").getBoundingClientRect();
        const onHeader = y < header.bottom;

        if (onHeader || group.classList.contains("page-group-collapsed") || !pages.length) {
            // Over a folder's name, a closed folder or an empty one: add the page at the end of that folder
            if (group === item.closest(".page-group")) return; // already in this folder
            drag.target = group;
            showDropBox(ownArea(group));
        } else {
            // Between pages: above the middle of a page = drop before it, otherwise after the last one
            drag.list = ownPageList(group);
            drag.before = pages.find((page) => {
                const rect = page.getBoundingClientRect();
                return y < rect.top + rect.height / 2;
            }) || null;
            const list = drag.list.getBoundingClientRect();
            const lineY = drag.before
                ? drag.before.getBoundingClientRect().top
                : pages.at(-1).getBoundingClientRect().bottom;
            showDropLine(lineY, list.left, list.width);
        }
    }
}
 
function endDrag(drop) {
    if (pending) {
        clearTimeout(pending.timer);
        pending = null;
    }
    if (!drag) return;
 
    const { item, kind, ghost, before, target, list, place } = drag;
    if (drop && kind === "group" && place === "inside") {
        expandGroup(target); // open it, so the new subfolder is visible
        target.querySelector(":scope > .subfolder-list").append(item);
        item.classList.add("subfolder");
    }
    if (drop && kind === "group" && place === "subfolder") {
        if (before) before.before(item);
        else subfoldersOf(target).filter((group) => group !== item).at(-1).after(item);
        item.classList.add("subfolder");
    }
    if (drop && kind === "group" && place === "folder") {
        if (before) before.before(item);
        else otherGroups(item).at(-1).after(item);
        item.classList.remove("subfolder");
    }
    if (drop && kind === "page" && target) {
        // Open a collapsed folder so the moved page is visible
        expandGroup(target);
        ownPageList(target).append(item);
    }
    if (drop && kind === "page" && list) {
        // Hidden pages (filtered out by search) are skipped, so drop right after the last shown page
        const last = [...list.querySelectorAll(":scope > .page-item")].filter((page) => page !== item && !page.hidden).at(-1);
        if (before) before.before(item);
        else last.after(item);
    }
    ghost.remove();
    item.classList.remove("is-dragging");
    dropLine.hidden = true;
    dropBox.hidden = true;
    document.body.classList.remove("is-dragging-group");
    drag = null;
}
 
document.addEventListener("pointermove", (event) => {
    if (pending) {
        pending.x = event.clientX;
        pending.y = event.clientY;
        const moved = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY);
        if (pending.touch && moved > 10) {
            clearTimeout(pending.timer); // the finger is scrolling, not dragging
            pending = null;
        } else if (!pending.touch && moved > 5) {
            beginDrag();
        }
    }
    if (drag) moveDrag(event.clientX, event.clientY);
});
 
document.addEventListener("pointerup", () => endDrag(true));
document.addEventListener("pointercancel", () => endDrag(false));
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") endDrag(false);
});
 
// While dragging: no page scrolling by touch, no long-press menu
document.addEventListener("touchmove", (event) => {
    if (drag) event.preventDefault();
}, { passive: false });
 
document.addEventListener("contextmenu", (event) => {
    if (pending || drag) event.preventDefault();
});
 
// While dragging: no page scrolling by touch, no long-press menu
document.addEventListener("touchmove", (event) => {
    if (drag) event.preventDefault();
}, { passive: false });
 
document.addEventListener("contextmenu", (event) => {
    if (pending || drag) event.preventDefault();
});
 
// Look for a new version a few seconds after the app starts
setTimeout(() => checkForUpdates(), 3000);
