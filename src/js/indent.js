import { Color } from "./vendor/tiptap.js";

// Tab key indenting, like Google Docs and Notion.
// Tab moves a paragraph or heading one step to the right, Shift+Tab moves it back.
// Backspace at the very start of an indented line also moves it back one step.
// The step is saved on the block as a number (data-indent="2"); style.css turns it into space.
//
// Lists, to-do lists, tables and code blocks keep their own Tab keys:
// in a list Tab makes a sub-item, in a table it jumps to the next cell,
// and in a code block it types a real tab.
// In a list or checklist inside a table cell, Tab first tries to make a sub-item,
// and only jumps to the next cell when it can't (see IndentBackspace below).
export const MAX_INDENT = 8;
const TYPES = ["paragraph", "heading"];
const ITEMS = ["listItem", "taskItem"];
const CELLS = ["tableCell", "tableHeader"];
const KEEP_OWN_TAB = [...ITEMS, ...CELLS];

// TipTap has no separate "add an attribute" helper in our bundle, so a copy of the Color
// extension is reused, with its own name (the same trick as quote-color.js)
export const Indent = Color.extend({
    name: "indent",
    // Runs after the lists and tables, so their Tab keys win
    priority: 50,

    addGlobalAttributes() {
        return [{
            types: TYPES,
            attributes: {
                indent: {
                    default: 0,
                    parseHTML: (element) => clamp(parseInt(element.getAttribute("data-indent"), 10) || 0),
                    renderHTML: (attributes) => (attributes.indent ? { "data-indent": attributes.indent } : {}),
                },
            },
        }];
    },

    addCommands() {
        return {
            indent: () => ({ tr, state, dispatch }) => changeIndent(tr, state, 1, dispatch),
            outdent: () => ({ tr, state, dispatch }) => changeIndent(tr, state, -1, dispatch),
        };
    },

    addKeyboardShortcuts() {
        return {
            Tab: () => handleTab(this.editor, 1),
            "Shift-Tab": () => handleTab(this.editor, -1),
        };
    },
});

// Keys that must run before TipTap's own (the Tab keys above run after the lists):
// - Backspace at the very start of an indented line moves it back one step
// - In a list or checklist inside a table cell, Tab makes a sub-item and Shift+Tab moves
//   a sub-item back out. Only when that can't be done (the first item, or an item that
//   is not a sub-item) do Tab and Shift+Tab jump to the next or previous cell as before.
export const IndentBackspace = Color.extend({
    name: "indentBackspace",
    priority: 200,
    addGlobalAttributes() {
        return [];
    },
    addCommands() {
        return {};
    },
    addKeyboardShortcuts() {
        const tabInCell = (direction) => {
            const { $from } = this.editor.state.selection;
            if (!insideOneOf(CELLS, $from)) return false;
            const items = listItemsAt($from);
            if (!items.length) return false;
            if (direction > 0) return this.editor.commands.sinkListItem(items[0]);
            // Shift+Tab only moves a sub-item back out; a top-level item goes to the previous cell
            if (items.length < 2) return false;
            return this.editor.commands.liftListItem(items[0]);
        };
        return {
            Tab: () => tabInCell(1),
            "Shift-Tab": () => tabInCell(-1),
            Backspace: () => {
                const { $from, empty } = this.editor.state.selection;
                if (!empty || $from.parentOffset !== 0) return false;
                if (!TYPES.includes($from.parent.type.name) || !$from.parent.attrs.indent) return false;
                return this.editor.commands.outdent();
            },
        };
    },
});

function clamp(value) {
    return Math.max(0, Math.min(MAX_INDENT, value));
}

function insideOneOf(names, $pos) {
    for (let depth = $pos.depth; depth > 0; depth--) {
        if (names.includes($pos.node(depth).type.name)) return true;
    }
    return false;
}

// The list items around the cursor inside its table cell, innermost first
// (for example ["taskItem", "taskItem"] for a sub-item of a checklist)
function listItemsAt($pos) {
    const items = [];
    for (let depth = $pos.depth; depth > 0; depth--) {
        const name = $pos.node(depth).type.name;
        if (CELLS.includes(name)) break;
        if (ITEMS.includes(name)) items.push(name);
    }
    return items;
}

function handleTab(editor, direction) {
    const { $from } = editor.state.selection;

    // A code block gets a real tab character (Shift+Tab does nothing there)
    if ($from.parent.type.name === "codeBlock") {
        if (direction > 0) editor.commands.insertContent("\t");
        return true;
    }

    // Lists and tables already had their turn. If they did nothing
    // (for example Tab on the first item of a list), keep the cursor in the page
    // instead of letting the browser jump to the next button.
    if (insideOneOf(KEEP_OWN_TAB, $from)) return true;

    return direction > 0 ? editor.commands.indent() : editor.commands.outdent();
}

// Moves every paragraph and heading in the selection one step in or out.
// Always returns true, so Tab never leaves the page.
function changeIndent(tr, state, direction, dispatch) {
    if (!dispatch) return true;
    const { from, to } = state.selection;
    state.doc.nodesBetween(from, to, (node, pos) => {
        if (!TYPES.includes(node.type.name)) return true;
        if (insideOneOf(KEEP_OWN_TAB, state.doc.resolve(pos + 1))) return false;
        const indent = clamp((node.attrs.indent || 0) + direction);
        if (indent !== (node.attrs.indent || 0)) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent });
        }
        return false;
    });
    return true;
}
