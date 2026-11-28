// Slash menu: type "/" in the page to add a block, like in Notion.
// Typing after the "/" filters the list. Arrow keys move, Enter picks, Esc closes.
// Each item runs the same action as its toolbar button (passed in as `actions`).

export function setupSlashMenu(editor, placeMenu, actions) {
    const menu = document.querySelector("#slash-menu");
    const list = menu.querySelector(".slash-menu-list");
    const items = [...menu.querySelectorAll(".slash-menu-group [data-slash]")];
    const groups = [...menu.querySelectorAll(".slash-menu-group")];
    const empty = menu.querySelector(".slash-menu-empty");
    const editorElement = editor.view.dom;

    let slashPos = null; // where the "/" is in the document while the menu is open
    let visible = [];    // the items that match what was typed
    let active = 0;      // index in `visible` of the highlighted item

    const isOpen = () => slashPos !== null;

    // The text typed after the "/", or null when the cursor has left it
    function currentQuery() {
        const { selection, doc } = editor.state;
        if (!selection.empty || slashPos > selection.from) return null;
        const $from = selection.$from;
        if (slashPos < $from.start()) return null; // the cursor moved to another block
        const text = doc.textBetween(slashPos, selection.from, "\n", "\n");
        if (!text.startsWith("/") || text.includes("\n")) return null;
        return text.slice(1);
    }

    function filter(query) {
        const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
        visible = items.filter((item) => {
            const text = `${item.querySelector(".menu-item-label").textContent} ${item.dataset.keywords}`.toLowerCase();
            const match = words.every((word) => text.includes(word));
            item.hidden = !match;
            return match;
        });
        groups.forEach((group) => {
            group.hidden = !group.querySelector("[data-slash]:not([hidden])");
        });
        empty.hidden = visible.length > 0;
        highlight(0);
    }

    function highlight(index) {
        active = visible.length ? (index + visible.length) % visible.length : 0;
        items.forEach((item) => item.setAttribute("aria-selected", "false"));
        const item = visible[active];
        if (!item) {
            editorElement.removeAttribute("aria-activedescendant");
            return;
        }
        item.setAttribute("aria-selected", "true");
        editorElement.setAttribute("aria-activedescendant", item.id);
        item.scrollIntoView({ block: "nearest" });
    }

    // Show the menu under the "/", or above it when there is no room below
    function place() {
        const coords = editor.view.coordsAtPos(slashPos);
        const height = menu.offsetHeight;
        const below = coords.bottom + 4;
        const top = below + height > window.innerHeight - 16 && coords.top - height - 4 > 16
            ? coords.top - height - 4
            : below;
        placeMenu(menu, top, coords.left);
    }

    function open(pos) {
        slashPos = pos;
        list.scrollTop = 0;
        filter("");
        menu.showPopover();
        place();
    }

    function close() {
        if (!isOpen()) return;
        slashPos = null;
        if (menu.matches(":popover-open")) menu.hidePopover();
        editorElement.removeAttribute("aria-activedescendant");
    }

    // Remove the "/" and the typed filter, then run the item's toolbar action
    function pick(item) {
        if (!item || !isOpen()) return;
        const key = item.dataset.slash;
        const from = slashPos;
        const to = editor.state.selection.from;
        close();
        if (key === "cancel") {
            editor.commands.focus();
            return;
        }
        editor.chain().focus().deleteRange({ from, to }).run();
        actions[key]?.();
    }

    // Open on a "/" typed at the start of a line or after a space; follow the typing while open
    editor.on("update", ({ transaction }) => {
        if (!editor.isEditable) return close();
        if (isOpen()) {
            slashPos = transaction.mapping.map(slashPos);
            const query = currentQuery();
            if (query === null) return close(); // the "/" is gone
            filter(query);
            if (!visible.length && query.endsWith(" ")) return close(); // nothing matches and a space was typed
            place();
            return;
        }
        const { selection } = editor.state;
        if (!selection.empty) return;
        const $from = selection.$from;
        if (!$from.parent.isTextblock || $from.parent.type.spec.code) return;
        const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 2), $from.parentOffset, null, "￼");
        if (/(^|\s)\/$/.test(before)) open(selection.from - 1);
    });

    // Clicking somewhere else in the page closes the menu
    editor.on("selectionUpdate", () => {
        if (isOpen() && currentQuery() === null) close();
    });
    editor.on("blur", close);
    window.addEventListener("resize", close);
    // Follow the "/" when the page scrolls (but not when the list itself scrolls)
    document.addEventListener("scroll", (event) => {
        if (isOpen() && event.target !== list) place();
    }, true);

    // Keys while the menu is open. Runs before the editor's own key handling (capture),
    // so Enter picks an item instead of starting a new line.
    editorElement.parentElement.addEventListener("keydown", (event) => {
        if (!isOpen() || event.isComposing) return;
        const keys = {
            ArrowDown: () => highlight(active + 1),
            ArrowUp:   () => highlight(active - 1),
            Enter:     () => visible.length ? pick(visible[active]) : close(),
            Tab:       () => visible.length ? pick(visible[active]) : close(),
            Escape:    () => close(),
        };
        const handle = keys[event.key];
        if (!handle) return;
        event.preventDefault();
        event.stopPropagation();
        handle();
    }, true);

    // Mouse: keep the cursor in the page, highlight on hover, pick on click
    menu.addEventListener("mousedown", (event) => event.preventDefault());
    menu.addEventListener("mousemove", (event) => {
        const item = event.target.closest(".slash-menu-group [data-slash]");
        if (item && item !== visible[active]) highlight(visible.indexOf(item));
    });
    menu.addEventListener("click", (event) => {
        pick(event.target.closest("[data-slash]"));
    });
}
