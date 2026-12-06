import { TextStyle } from "./vendor/tiptap.js";
import { QUOTE_COLORS } from "./quote-color.js";
import { isCellSelection } from "./table-toolbar.js";

// Tags (also called pills): short labels with a soft colored background, like a project
// status in a table ("In construction", "Waitlist"). They use the same background colors
// as colored quotes. A tag is saved on the text as a color name, like quote colors:
//   <span class="tag" data-tag="blue">Waitlist</span>
// so style.css can show a matching shade in light and in dark mode.
//
// How to add tags (the Tag button, in the top toolbar and in the table cell toolbar):
// - Select table cells (or a whole column with its grip) and pick a color: the text of
//   every cell becomes a tag. Text with commas becomes several tags: "Residential, Maine".
// - Select some text and pick a color: the selected text becomes a tag.
// - With only the cursor in some text, the text around it (up to a comma) becomes a tag.
// Picking a color for something that is already a tag changes its color. "No tag" removes it.

const COLOR_LABELS = {
    grey: "Grey", brown: "Brown", orange: "Orange", yellow: "Yellow", green: "Green",
    blue: "Blue", purple: "Purple", pink: "Pink", red: "Red",
};
export const TAG_COLORS = QUOTE_COLORS.filter((color) => color !== "default");

// TipTap has no separate "new mark" helper in our bundle, so a copy of the TextStyle mark
// (a <span>) is reused with its own name, the same trick as QuoteColor
export const Tag = TextStyle.extend({
    name: "tag",
    priority: 1001, // the outside span, so bold or colored text inside a tag stays one tag
    inclusive: false, // typing right after a tag does not make the tag longer
    addOptions() {
        return { HTMLAttributes: {} };
    },
    addAttributes() {
        return {
            color: {
                default: "grey",
                parseHTML: (element) => element.getAttribute("data-tag") || "grey",
                renderHTML: (attributes) => ({ "data-tag": attributes.color }),
            },
        };
    },
    parseHTML() {
        return [{ tag: "span[data-tag]" }];
    },
    renderHTML({ HTMLAttributes }) {
        return ["span", { ...HTMLAttributes, class: "tag" }, 0];
    },
    addCommands() {
        return {};
    },
});

// ---------------------------------------------------------------- finding tags and text

// Each paragraph or heading between from and to: the node, where its text starts,
// and the part of it inside the range
function textblocks(doc, from, to) {
    const blocks = [];
    doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return true;
        const start = pos + 1;
        const end = start + node.content.size;
        blocks.push({ node, start, from: Math.max(from, start), to: Math.min(to, end) });
        return false;
    });
    return blocks;
}

// The tags in a paragraph. Text next to each other with the same tag color is one tag.
function tagsIn(block, type) {
    const tags = [];
    block.node.forEach((child, offset) => {
        const mark = type.isInSet(child.marks);
        if (!mark) return;
        const from = block.start + offset;
        const to = from + child.nodeSize;
        const last = tags[tags.length - 1];
        if (last && last.to === from && last.color === mark.attrs.color) last.to = to;
        else tags.push({ from, to, color: mark.attrs.color });
    });
    return tags;
}

const touches = (tag, from, to) => (from === to ? tag.from <= from && from <= tag.to : tag.from < to && from < tag.to);

// Every character of a paragraph with its position. Pictures, page links and other
// things that are not text count as a line break, so a tag never goes across them.
function characters(block) {
    const chars = [];
    block.node.forEach((child, offset) => {
        const pos = block.start + offset;
        if (child.isText) for (let i = 0; i < child.text.length; i++) chars.push({ ch: child.text[i], pos: pos + i });
        else chars.push({ ch: "\n", pos });
    });
    return chars;
}

// Turn the text between from and to into tags. Commas split it into several tags, and each
// comma (with the spaces after it) becomes one space. Returns nothing; changes tr.
function makeTags(tr, block, from, to, color, type) {
    const chars = characters(block).filter((c) => c.pos >= from && c.pos < to);
    const pieces = [[]];
    const commas = [];
    chars.forEach((c) => {
        if (c.ch === ",") commas.push(c.pos);
        if (c.ch === "," || c.ch === "\n") pieces.push([]);
        else pieces[pieces.length - 1].push(c);
    });
    pieces.forEach((piece) => {
        while (piece.length && /\s/.test(piece[0].ch)) piece.shift();
        while (piece.length && /\s/.test(piece[piece.length - 1].ch)) piece.pop();
        if (piece.length) tr.addMark(piece[0].pos, piece[piece.length - 1].pos + 1, type.create({ color }));
    });
    // From the last comma to the first, so the positions of the others stay right
    const byPos = new Map(chars.map((c) => [c.pos, c.ch]));
    [...commas].reverse().forEach((pos) => {
        let end = pos + 1;
        while (byPos.has(end) && /\s/.test(byPos.get(end))) end++;
        tr.insertText(" ", pos, end);
    });
}

// The text around the cursor, up to a comma (or the start and end of the paragraph)
function pieceAround(block, pos) {
    let from = block.start;
    let to = block.start + block.node.content.size;
    characters(block).forEach((c) => {
        if (c.ch !== "," && c.ch !== "\n") return;
        if (c.pos < pos) from = Math.max(from, c.pos + 1);
        else to = Math.min(to, c.pos);
    });
    return { from, to };
}

// The paragraphs a change works on: whole cells for a cell selection, otherwise the selection
function targets(selection, doc) {
    if (isCellSelection(selection)) {
        const blocks = [];
        selection.forEachCell((cell, pos) => blocks.push(...textblocks(doc, pos + 1, pos + cell.nodeSize - 1)));
        return { cells: true, blocks };
    }
    return { cells: false, blocks: textblocks(doc, selection.from, selection.to) };
}

// ---------------------------------------------------------------- changing tags

// color: a color name, or null to remove tags
function applyTag(tr, color, type) {
    const { selection, doc } = tr;
    const { cells, blocks } = targets(selection, doc);
    const { from, to, empty } = selection;

    // From the last paragraph to the first: removing commas moves the text after them
    [...blocks].reverse().forEach((block) => {
        const all = tagsIn(block, type);
        const found = cells ? all : all.filter((tag) => touches(tag, from, to));
        if (!color) {
            found.forEach((tag) => tr.removeMark(tag.from, tag.to, type));
            if (!empty) tr.removeMark(block.from, block.to, type);
            return;
        }
        // Already a tag: change its color
        if (found.length) {
            found.forEach((tag) => tr.addMark(tag.from, tag.to, type.create({ color })));
            return;
        }
        // Other tags in the same selection: only change those, and leave this paragraph alone
        if (!cells && !empty && blocks.some((other) => tagsIn(other, type).some((tag) => touches(tag, from, to)))) return;
        if (cells) makeTags(tr, block, block.start, block.start + block.node.content.size, color, type);
        else if (empty) {
            const piece = pieceAround(block, from);
            makeTags(tr, block, piece.from, piece.to, color, type);
        } else makeTags(tr, block, block.from, block.to, color, type);
    });
    return true;
}

// The tag color in the selection (null: no tags, undefined: tags of different colors)
function currentColor(state, type) {
    const { cells, blocks } = targets(state.selection, state.doc);
    const { from, to } = state.selection;
    const colors = new Set();
    blocks.forEach((block) => {
        tagsIn(block, type).forEach((tag) => {
            if (cells || touches(tag, from, to)) colors.add(tag.color);
        });
    });
    if (!colors.size) return null;
    return colors.size === 1 ? [...colors][0] : undefined;
}

// ---------------------------------------------------------------- the menu on the page

export function setupTags(editor, placeMenu) {
    const menu = document.querySelector("#tag-menu");
    const button = document.querySelector('.toolbar [data-command="tag"]');
    const toolbar = document.querySelector(".toolbar");
    if (!menu || !button) return;
    const type = () => editor.schema.marks.tag;

    // The menu: "No tag", then a sample tag in each color
    const none = document.createElement("button");
    none.className = "menu-item";
    none.setAttribute("role", "menuitemradio");
    none.dataset.tag = "none";
    none.innerHTML = '<span class="menu-item-label">No tag</span>';
    menu.append(none);
    TAG_COLORS.forEach((color) => {
        const item = document.createElement("button");
        item.className = "menu-item";
        item.setAttribute("role", "menuitemradio");
        item.dataset.tag = color;
        item.innerHTML = `<span class="menu-item-label"><span class="tag" data-tag="${color}">${COLOR_LABELS[color]}</span></span>`;
        menu.append(item);
    });

    // Keep the selection (and selected cells) while the menu is used
    menu.addEventListener("mousedown", (event) => event.preventDefault());

    button.addEventListener("click", () => {
        placeMenu(menu, toolbar.getBoundingClientRect().bottom + 8, button.getBoundingClientRect().left);
    });

    menu.addEventListener("click", (event) => {
        const item = event.target.closest(".menu-item[data-tag]");
        if (!item || !editor.isEditable) return;
        const color = item.dataset.tag === "none" ? null : item.dataset.tag;
        editor.chain().focus().command(({ tr }) => applyTag(tr, color, type())).run();
        menu.hidePopover();
    });

    // Show the current color in the menu, and press the button when the cursor is in a tag
    function refresh() {
        const color = currentColor(editor.state, type());
        menu.querySelectorAll(".menu-item[data-tag]").forEach((item) => {
            item.setAttribute("aria-checked", item.dataset.tag === (color === null ? "none" : color));
        });
        button.setAttribute("aria-pressed", Boolean(color) || color === undefined);
    }
    editor.on("transaction", refresh);
}
