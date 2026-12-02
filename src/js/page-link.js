import { Node } from "./vendor/tiptap.js";
import { headingsOf, findHeading, ensureHeadingId } from "./headings.js";

// Links to other pages: a small chip in the text that opens another page.
// The link remembers the page by its id (not its name), so it keeps working when
// the page is renamed or moved to another folder. A deleted page shows "Page deleted".
//
// Saved in the page as: <span data-page-link="PAGE-ID" class="page-link">Page name</span>
// The name inside is only a fallback; the chip always shows the page's current name.
//
// A link can also point to a section (a heading) of a page:
// <span data-page-link="PAGE-ID" data-heading="HEADING-ID" data-heading-title="Heading" ...>
// It shows "Page › Heading" (or just "Heading" on the same page) and scrolls to the heading.

// app.js fills these in: it knows the pages in the sidebar and how to open one
export const pageDirectory = {
    find: (id) => null,   // -> { id, title, folder } or null when the page does not exist
    all: () => [],        // -> every page, in sidebar order
    open: (id, headingId) => {}, // opens the page, and scrolls to the heading when one is given
    currentId: () => null // the page open in the editor (not offered in the picker)
};

export const DELETED_LABEL = "Page deleted";
const SEPARATOR = " › ";

// The newest heading names seen in each page (pageId -> Map of headingId -> name).
// A link to a section of another page shows the name the heading had when the link was made,
// unless that page was opened since: then it shows the new name.
const headingNames = new Map();

export function rememberHeadings(pageId, headings) {
    if (!pageId) return;
    headingNames.set(pageId, new Map(headings.filter((heading) => heading.id).map((heading) => [heading.id, heading.text])));
}

function headingName(attrs) {
    return headingNames.get(attrs.pageId)?.get(attrs.headingId) || attrs.headingTitle || "Section";
}

// What a chip says, for the page open in `editor`. missing: the page or the section is gone.
function linkLabel(attrs, editor) {
    const page = pageDirectory.find(attrs.pageId);
    if (!page) return { text: DELETED_LABEL, missing: true, tooltip: "This page was deleted" };
    if (!attrs.headingId) return { text: page.title, missing: false, tooltip: "Open page" };
    if (attrs.pageId === pageDirectory.currentId() && editor) {
        const heading = findHeading(editor, attrs.headingId);
        if (!heading) return { text: attrs.headingTitle || page.title, missing: true, tooltip: "This section was deleted" };
        return { text: heading.text, missing: false, tooltip: "Go to section" };
    }
    return { text: `${page.title}${SEPARATOR}${headingName(attrs)}`, missing: false, tooltip: "Open section" };
}

// Plain text of a link, for Word export and copying (the open page is not known there)
function plainLabel(attrs) {
    const page = pageDirectory.find(attrs.pageId);
    if (!page) return DELETED_LABEL;
    return attrs.headingId ? `${page.title}${SEPARATOR}${headingName(attrs)}` : page.title;
}

// The HTML of a link, as saved in the page. Also put on the clipboard by "Copy link to section".
export function pageLinkHtml(attrs) {
    const span = document.createElement("span");
    span.dataset.pageLink = attrs.pageId;
    if (attrs.headingId) {
        span.dataset.heading = attrs.headingId;
        span.dataset.headingTitle = attrs.headingTitle || "";
    }
    span.className = "page-link";
    span.textContent = plainLabel(attrs);
    return { html: span.outerHTML, text: span.textContent };
}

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
            // Link to a section: the heading's id, and its text when the link was made
            headingId: {
                default: null,
                parseHTML: (element) => element.getAttribute("data-heading"),
                renderHTML: () => ({}),
            },
            headingTitle: {
                default: "",
                parseHTML: (element) => element.getAttribute("data-heading-title") || "",
                renderHTML: () => ({}),
            },
        };
    },

    // The id that links use to find a heading (see js/headings.js)
    addGlobalAttributes() {
        return [{
            types: ["heading"],
            attributes: {
                headingId: {
                    default: null,
                    keepOnSplit: false, // pressing Enter in a heading does not copy its id
                    parseHTML: (element) => element.getAttribute("data-heading-id"),
                    renderHTML: (attributes) => attributes.headingId ? { "data-heading-id": attributes.headingId } : {},
                },
            },
        }];
    },

    parseHTML() {
        return [{ tag: "span[data-page-link]" }];
    },

    renderHTML({ node }) {
        const { pageId, headingId, headingTitle, title } = node.attrs;
        const page = pageDirectory.find(pageId);
        const attributes = { "data-page-link": pageId, class: "page-link" };
        if (headingId) Object.assign(attributes, { "data-heading": headingId, "data-heading-title": headingTitle });
        return ["span", attributes, page ? plainLabel(node.attrs) : title || DELETED_LABEL];
    },

    renderText({ node }) {
        return plainLabel(node.attrs);
    },

    addNodeView() {
        return ({ node, editor }) => {
            let current = node;
            const dom = document.createElement("span");
            dom.className = "page-link";
            dom.contentEditable = "false";
            dom.setAttribute("role", "link");
            const label = document.createElement("span");
            label.className = "page-link-label";
            dom.append(label);

            function render() {
                const { text, missing, tooltip } = linkLabel(current.attrs, editor);
                label.textContent = text;
                dom.classList.toggle("page-link-deleted", missing);
                dom.classList.toggle("page-link-section", Boolean(current.attrs.headingId));
                dom.dataset.tooltip = tooltip;
                dom.setAttribute("aria-disabled", String(missing));
            }

            // One click opens the page. Pressing the mouse does not move the cursor,
            // so the click is not lost to the editor.
            dom.addEventListener("mousedown", (event) => {
                if (event.button === 0) event.preventDefault();
            });
            dom.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (linkLabel(current.attrs, editor).missing) return;
                pageDirectory.open(current.attrs.pageId, current.attrs.headingId);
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

// Word export: each chip becomes the page's plain name (and the section's, for a section link)
export function plainPageLinks(html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    template.content.querySelectorAll("[data-page-link]").forEach((link) => {
        link.replaceWith(plainLabel({
            pageId: link.getAttribute("data-page-link"),
            headingId: link.getAttribute("data-heading"),
            headingTitle: link.getAttribute("data-heading-title"),
        }));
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
// Typing after it searches the pages, and the sections (headings) of this page.
// Starting the search with "#" searches only the sections. ("Link to section" in the "/" menu does that too.)
// Arrow keys move, Enter picks, Esc closes.
export function setupPagePicker(editor, placeMenu) {
    const menu = document.querySelector("#page-picker");
    const list = menu.querySelector(".page-picker-list");
    const empty = menu.querySelector(".page-picker-empty");
    const itemTemplate = document.querySelector("#page-picker-item-template");
    const sectionTemplate = document.querySelector("#page-picker-section-template");
    const editorElement = editor.view.dom;

    let triggerPos = null; // where the "@" or "[[" starts while the picker is open
    let trigger = "";      // "@", "[[" or "" (opened from the "/" menu)
    let sectionsOnly = false; // opened with "Link to section": only this page's headings
    let items = [];        // the pages and sections that match what was typed (menu items)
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
        const onlySections = sectionsOnly || query.trimStart().startsWith("#");
        const words = query.replace(/^\s*#/, "").toLowerCase().trim().split(/\s+/).filter(Boolean);
        const matches = (text) => words.every((word) => text.toLowerCase().includes(word));
        const currentId = pageDirectory.currentId();
        const pages = onlySections ? [] : pageDirectory.all().filter((page) => {
            return page.id !== currentId && matches(`${page.title} ${page.folder}`);
        });
        // Sections of this page (not the heading being typed in)
        const sections = headingsOf(editor)
            .map((heading, index) => ({ ...heading, index }))
            .filter((heading) => !(triggerPos > heading.pos && triggerPos < heading.end) && matches(heading.text));
        const pageItems = pages.map((page) => {
            const item = itemTemplate.content.firstElementChild.cloneNode(true);
            item.dataset.pageId = page.id;
            item.querySelector(".menu-item-label").textContent = page.title;
            item.querySelector(".page-picker-folder").textContent = page.folder;
            return item;
        });
        const sectionItems = sections.map((heading) => {
            const item = sectionTemplate.content.firstElementChild.cloneNode(true);
            item.dataset.headingIndex = heading.index;
            item.dataset.level = heading.level;
            item.querySelector(".menu-item-label").textContent = heading.text;
            return item;
        });
        // Pages first; when searching with "#" or from "Link to section", only sections
        items = [...pageItems, ...sectionItems];
        items.forEach((item, index) => { item.id = `page-picker-item-${index}`; });
        if (pageItems.length && sectionItems.length) sectionItems[0].classList.add("page-picker-first-section");
        list.querySelectorAll(".menu-item").forEach((item) => item.remove());
        list.prepend(...items);
        list.setAttribute("aria-label", onlySections ? "Link to section" : "Link to page or section");
        empty.textContent = onlySections ? "No sections found" : "No pages found";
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
        sectionsOnly = false;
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
        if (item.dataset.headingIndex !== undefined) {
            // A section of this page: give its heading an id (if it has none) and link to it
            const heading = headingsOf(editor)[Number(item.dataset.headingIndex)];
            const pageId = pageDirectory.currentId();
            if (!heading || !pageId) return;
            const headingId = ensureHeadingId(editor, heading.pos);
            editor.chain().focus().deleteRange({ from, to }).insertContent([
                { type: "pageLink", attrs: { pageId, title: pageDirectory.find(pageId)?.title || "", headingId, headingTitle: heading.text } },
                { type: "text", text: " " },
            ]).run();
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
    // "Link to section" in the "/" menu: the same, but only this page's sections
    return {
        openAtCursor({ sections = false } = {}) {
            if (!editor.isEditable) return;
            editor.commands.focus();
            // Wait until the key that picked it (Enter) is done, so it does not also pick a page
            setTimeout(() => {
                if (!editor.isEditable || isOpen()) return;
                sectionsOnly = sections;
                open(editor.state.selection.from, "");
            });
        },
    };
}
