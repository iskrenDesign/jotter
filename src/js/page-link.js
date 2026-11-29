import { Node } from "./vendor/tiptap.js";

// Links to other pages: a small chip in the text that opens another page.
// The link remembers the page by its id (not its name), so it keeps working when
// the page is renamed or moved to another folder. A deleted page shows "Page deleted".
//
// Saved in the page as: <span data-page-link="PAGE-ID" class="page-link">Page name</span>
// The name inside is only a fallback; the chip always shows the page's current name.

// app.js fills these in: it knows the pages in the sidebar and how to open one
export const pageDirectory = {
    find: (id) => null,   // -> { id, title, folder } or null when the page does not exist
    all: () => [],        // -> every page, in sidebar order
    open: (id) => {},     // opens the page
    currentId: () => null // the page open in the editor (not offered in the picker)
};

export const DELETED_LABEL = "Page deleted";

// Every chip on screen, so they can all show a new name right after a rename
const chips = new Set();

export function refreshPageLinks() {
    chips.forEach((render) => render());
}

export const PageLink = Node.create({
    name: "pageLink",
    group: "inline",
    inline: true,
    atom: true,
    selectable: true,

    addAttributes() {
        return {
            pageId: {
                default: null,
                parseHTML: (element) => element.getAttribute("data-page-link"),
                renderHTML: () => ({}),
            },
            title: {
                default: "",
                parseHTML: (element) => element.textContent,
                renderHTML: () => ({}),
            },
        };
    },

    parseHTML() {
        return [{ tag: "span[data-page-link]" }];
    },

    renderHTML({ node }) {
        const page = pageDirectory.find(node.attrs.pageId);
        return ["span", { "data-page-link": node.attrs.pageId, class: "page-link" }, page ? page.title : node.attrs.title || DELETED_LABEL];
    },

    renderText({ node }) {
        return pageDirectory.find(node.attrs.pageId)?.title || DELETED_LABEL;
    },

    addNodeView() {
        return ({ node }) => {
            let current = node;
            const dom = document.createElement("span");
            dom.className = "page-link";
            dom.contentEditable = "false";
            dom.setAttribute("role", "link");
            const label = document.createElement("span");
            label.className = "page-link-label";
            dom.append(label);

            function render() {
                const page = pageDirectory.find(current.attrs.pageId);
                label.textContent = page ? page.title : DELETED_LABEL;
                dom.classList.toggle("page-link-deleted", !page);
                dom.dataset.tooltip = page ? "Open page" : "This page was deleted";
                dom.setAttribute("aria-disabled", String(!page));
            }

            // One click opens the page. Pressing the mouse does not move the cursor,
            // so the click is not lost to the editor.
            dom.addEventListener("mousedown", (event) => {
                if (event.button === 0) event.preventDefault();
            });
            dom.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (pageDirectory.find(current.attrs.pageId)) pageDirectory.open(current.attrs.pageId);
            });

            render();
            chips.add(render);

            return {
                dom,
                update(updated) {
                    if (updated.type !== current.type) return false;
                    current = updated;
                    render();
                    return true;
                },
                ignoreMutation: () => true,
                destroy() {
                    chips.delete(render);
                },
            };
        };
    },
});

// Page link HTML helpers, used by export and import (they work on saved page HTML)

// Word export: each chip becomes the page's plain name
export function plainPageLinks(html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    template.content.querySelectorAll("[data-page-link]").forEach((link) => {
        const page = pageDirectory.find(link.getAttribute("data-page-link"));
        link.replaceWith(page ? page.title : DELETED_LABEL);
    });
    return template.innerHTML;
}

// .jot import: imported pages get new ids, so links between them are pointed at the new ids.
// ids: old id -> new id. Links to pages that were not in the file are left as they are.
export function remapPageLinks(html, ids) {
    if (!html.includes("data-page-link")) return html;
    const template = document.createElement("template");
    template.innerHTML = html;
    template.content.querySelectorAll("[data-page-link]").forEach((link) => {
        const newId = ids.get(link.getAttribute("data-page-link"));
        if (newId) link.setAttribute("data-page-link", newId);
    });
    return template.innerHTML;
}

// Page picker: type "@" or "[[" in the page (or pick "Link to page" in the "/" menu).
// Typing after it searches the pages. Arrow keys move, Enter picks, Esc closes.
export function setupPagePicker(editor, placeMenu) {
    const menu = document.querySelector("#page-picker");
    const list = menu.querySelector(".page-picker-list");
    const empty = menu.querySelector(".page-picker-empty");
    const itemTemplate = document.querySelector("#page-picker-item-template");
    const editorElement = editor.view.dom;

    let triggerPos = null; // where the "@" or "[[" starts while the picker is open
    let trigger = "";      // "@", "[[" or "" (opened from the "/" menu)
    let items = [];        // the pages that match what was typed (menu items)
    let active = 0;

    const isOpen = () => triggerPos !== null;

    // The text typed after the trigger, or null when the cursor has left it
    function currentQuery() {
        const { selection, doc } = editor.state;
        if (!selection.empty || triggerPos > selection.from) return null;
        if (triggerPos < selection.$from.start()) return null; // the cursor moved to another block
        const text = doc.textBetween(triggerPos, selection.from, "\n", "\n");
        if (!text.startsWith(trigger) || text.includes("\n")) return null;
        return text.slice(trigger.length);
    }

    function filter(query) {
        const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
        const currentId = pageDirectory.currentId();
        const pages = pageDirectory.all().filter((page) => {
            if (page.id === currentId) return false;
            const text = `${page.title} ${page.folder}`.toLowerCase();
            return words.every((word) => text.includes(word));
        });
        items = pages.map((page, index) => {
            const item = itemTemplate.content.firstElementChild.cloneNode(true);
            item.id = `page-picker-item-${index}`;
            item.dataset.pageId = page.id;
            item.querySelector(".menu-item-label").textContent = page.title;
            item.querySelector(".page-picker-folder").textContent = page.folder;
            return item;
        });
        list.querySelectorAll(".menu-item").forEach((item) => item.remove());
        list.prepend(...items);
        empty.hidden = items.length > 0;
        highlight(0);
    }

    function highlight(index) {
        active = items.length ? (index + items.length) % items.length : 0;
        items.forEach((item) => item.setAttribute("aria-selected", "false"));
        const item = items[active];
        if (!item) {
            editorElement.removeAttribute("aria-activedescendant");
            return;
        }
        item.setAttribute("aria-selected", "true");
        editorElement.setAttribute("aria-activedescendant", item.id);
        item.scrollIntoView({ block: "nearest" });
    }

    // Under the trigger, or above it when there is no room below
    function place() {
        const coords = editor.view.coordsAtPos(triggerPos);
        const height = menu.offsetHeight;
        const below = coords.bottom + 4;
        const top = below + height > window.innerHeight - 16 && coords.top - height - 4 > 16
            ? coords.top - height - 4
            : below;
        placeMenu(menu, top, coords.left);
    }

    function open(pos, text) {
        triggerPos = pos;
        trigger = text;
        list.scrollTop = 0;
        filter("");
        menu.showPopover();
        place();
    }

    function close() {
        if (!isOpen()) return;
        triggerPos = null;
        if (menu.matches(":popover-open")) menu.hidePopover();
        editorElement.removeAttribute("aria-activedescendant");
    }

    // Replace the trigger and the typed search with the page chip
    function pick(item) {
        if (!item || !isOpen()) return;
        const from = triggerPos;
        const to = editor.state.selection.from;
        close();
        if (item.dataset.pick === "cancel") {
            editor.commands.focus();
            return;
        }
        const page = pageDirectory.find(item.dataset.pageId);
        if (!page) return;
        editor.chain().focus().deleteRange({ from, to }).insertContent([
            { type: "pageLink", attrs: { pageId: page.id, title: page.title } },
            { type: "text", text: " " },
        ]).run();
    }

    // Open on "@" (at the start of a line or after a space) or on "[["; follow the typing while open
    editor.on("update", ({ transaction }) => {
        if (!editor.isEditable) return close();
        if (isOpen()) {
            triggerPos = transaction.mapping.map(triggerPos, -1); // stays before text typed right at it
            const query = currentQuery();
            if (query === null) return close(); // the trigger is gone
            filter(query);
            if (!items.length && query.endsWith(" ")) return close(); // nothing matches and a space was typed
            place();
            return;
        }
        const { selection } = editor.state;
        if (!selection.empty || !transaction.docChanged) return;
        const $from = selection.$from;
        if (!$from.parent.isTextblock || $from.parent.type.spec.code) return;
        const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 2), $from.parentOffset, null, "￼");
        if (before.endsWith("[[")) open(selection.from - 2, "[[");
        else if (/(^|\s)@$/.test(before)) open(selection.from - 1, "@");
    });

    editor.on("selectionUpdate", () => {
        if (isOpen() && currentQuery() === null) close();
    });
    editor.on("blur", close);
    window.addEventListener("resize", close);
    document.addEventListener("scroll", (event) => {
        if (isOpen() && event.target !== list) place();
    }, true);

    // Keys while the picker is open (before the editor's own handling, so Enter picks)
    editorElement.parentElement.addEventListener("keydown", (event) => {
        if (!isOpen() || event.isComposing) return;
        const keys = {
            ArrowDown: () => highlight(active + 1),
            ArrowUp:   () => highlight(active - 1),
            Enter:     () => items.length ? pick(items[active]) : close(),
            Tab:       () => items.length ? pick(items[active]) : close(),
            Escape:    () => close(),
        };
        const handle = keys[event.key];
        if (!handle) return;
        event.preventDefault();
        event.stopPropagation();
        handle();
    }, true);

    menu.addEventListener("mousedown", (event) => event.preventDefault());
    menu.addEventListener("mousemove", (event) => {
        const item = event.target.closest(".page-picker-list .menu-item");
        if (item && item !== items[active]) highlight(items.indexOf(item));
    });
    menu.addEventListener("click", (event) => {
        pick(event.target.closest(".page-picker-list .menu-item, [data-pick='cancel']"));
    });

    // "Link to page" in the "/" menu: open the picker at the cursor, typing then searches
    return {
        openAtCursor() {
            if (!editor.isEditable) return;
            editor.commands.focus();
            // Wait until the key that picked it (Enter) is done, so it does not also pick a page
            setTimeout(() => {
                if (editor.isEditable && !isOpen()) open(editor.state.selection.from, "");
            });
        },
    };
}
