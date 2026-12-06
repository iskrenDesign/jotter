import { Color } from "./vendor/tiptap.js";
import { QUOTE_COLORS } from "./quote-color.js";

// Table cell toolbar: when whole cells are selected (drag across cells, triple-click a cell,
// or click a row or column grip), a small toolbar shows above them with:
// - cell fill and border colors (the same colors as quotes), and which borders show
// - bold, italic, underline, strikethrough, text alignment and lists
// - text position in the cell: top, middle or bottom (only here, not in the top toolbar)
// - tags: the text of each cell becomes a colored tag (js/tag.js)
//
// The styles are saved on each cell as names, like quote colors, so style.css can show
// the right shade in light and in dark mode:
//   data-fill="blue"           the cell's background
//   data-border-top="none"     a border that is turned off
//   data-border-top="red"      a border with a color (no attribute = the normal border)
//   data-valign="middle"       text position (no attribute = top)

const SIDES = ["top", "right", "bottom", "left"];
const SIDE_ATTRIBUTE = { top: "borderTop", right: "borderRight", bottom: "borderBottom", left: "borderLeft" };
const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };

// The border buttons, in the order of the design. Each one names the borders it turns on or off.
const BORDER_BUTTONS = [
    { name: "all",              icon: "border-all",    label: "All borders" },
    { name: "outer",            icon: "border-out",    label: "Outside borders" },
    { name: "inner",            icon: "border-x",      label: "Inside borders" },
    { name: "top",              icon: "border-top",    label: "Top border" },
    { name: "bottom",           icon: "border-bottom", label: "Bottom border" },
    { name: "left",             icon: "border-left",   label: "Left border" },
    { name: "right",            icon: "border-left-1", label: "Right border" },
    { name: "inner-horizontal", icon: "border-mid",    label: "Inside horizontal borders" },
    { name: "inner-vertical",   icon: "border-mid-1",  label: "Inside vertical borders" },
];

const COLOR_LABELS = {
    default: "Default", grey: "Grey", brown: "Brown", orange: "Orange", yellow: "Yellow",
    green: "Green", blue: "Blue", purple: "Purple", pink: "Pink", red: "Red",
};

// ---------------------------------------------------------------- saved cell attributes

function dataAttribute(key, html) {
    return {
        default: null,
        parseHTML: (element) => element.getAttribute(html),
        renderHTML: (attributes) => (attributes[key] ? { [html]: attributes[key] } : {}),
    };
}

// The same trick as QuoteColor: a copy of the Color extension, with its own name,
// adds the attributes to table cells and header cells
export const TableCellStyle = Color.extend({
    name: "tableCellStyle",
    addGlobalAttributes() {
        return [{
            types: ["tableCell", "tableHeader"],
            attributes: {
                fill: dataAttribute("fill", "data-fill"),
                borderTop: dataAttribute("borderTop", "data-border-top"),
                borderRight: dataAttribute("borderRight", "data-border-right"),
                borderBottom: dataAttribute("borderBottom", "data-border-bottom"),
                borderLeft: dataAttribute("borderLeft", "data-border-left"),
                verticalAlign: dataAttribute("verticalAlign", "data-valign"),
            },
        }];
    },
    addCommands() {
        return {};
    },
});

// ---------------------------------------------------------------- the selected cells

// A selection of whole cells (not text inside one cell)
export function isCellSelection(selection) {
    return Boolean(selection && selection.$anchorCell && typeof selection.forEachCell === "function");
}

// Where every cell of a table sits in the grid. Merged cells cover several grid squares.
export function tableGrid(table) {
    const cells = [];
    const grid = [];
    table.forEach((row, rowOffset, rowIndex) => {
        grid[rowIndex] = grid[rowIndex] || [];
        let column = 0;
        row.forEach((cell, cellOffset) => {
            while (grid[rowIndex][column] !== undefined) column++;
            const rowspan = cell.attrs.rowspan || 1;
            const colspan = cell.attrs.colspan || 1;
            const index = cells.push({
                node: cell,
                offset: rowOffset + 1 + cellOffset, // from the start of the table's content
                top: rowIndex,
                left: column,
                bottom: rowIndex + rowspan,
                right: column + colspan,
            }) - 1;
            for (let y = rowIndex; y < rowIndex + rowspan; y++) {
                grid[y] = grid[y] || [];
                for (let x = column; x < column + colspan; x++) grid[y][x] = index;
            }
            column += colspan;
        });
    });
    return { cells, grid };
}

// The selected cells, the table they are in, and the rectangle they cover
function selectedCells(state) {
    const { selection } = state;
    if (!isCellSelection(selection)) return null;
    const $cell = selection.$anchorCell;
    const table = $cell.node(-1);
    const tableStart = $cell.start(-1);
    const map = tableGrid(table);
    const byOffset = new Map(map.cells.map((cell, index) => [cell.offset, index]));
    const chosen = [];
    selection.forEachCell((node, pos) => {
        const index = byOffset.get(pos - tableStart);
        if (index !== undefined) chosen.push(index);
    });
    if (!chosen.length) return null;
    const rect = { top: Infinity, left: Infinity, bottom: 0, right: 0 };
    chosen.forEach((index) => {
        const cell = map.cells[index];
        rect.top = Math.min(rect.top, cell.top);
        rect.left = Math.min(rect.left, cell.left);
        rect.bottom = Math.max(rect.bottom, cell.bottom);
        rect.right = Math.max(rect.right, cell.right);
    });
    return { table, tableStart, map, chosen, rect };
}

// The cells on the other side of one side of a cell
function neighbours(map, cell, side) {
    const found = new Set();
    const at = (y, x) => (map.grid[y] ? map.grid[y][x] : undefined);
    if (side === "top" || side === "bottom") {
        const y = side === "top" ? cell.top - 1 : cell.bottom;
        for (let x = cell.left; x < cell.right; x++) if (at(y, x) !== undefined) found.add(at(y, x));
    } else {
        const x = side === "left" ? cell.left - 1 : cell.right;
        for (let y = cell.top; y < cell.bottom; y++) if (at(y, x) !== undefined) found.add(at(y, x));
    }
    return [...found];
}

// Is this side of a selected cell on the outside edge of the selection?
function isOuter(cell, side, rect) {
    if (side === "top") return cell.top === rect.top;
    if (side === "bottom") return cell.bottom === rect.bottom;
    if (side === "left") return cell.left === rect.left;
    return cell.right === rect.right;
}

// Which sides of the selected cells a border button works on
function borderTargets(info, button) {
    const targets = [];
    info.chosen.forEach((index) => {
        const cell = info.map.cells[index];
        SIDES.forEach((side) => {
            const outer = isOuter(cell, side, info.rect);
            const horizontal = side === "top" || side === "bottom";
            const wanted = {
                "all": true,
                "outer": outer,
                "inner": !outer,
                "top": outer && side === "top",
                "bottom": outer && side === "bottom",
                "left": outer && side === "left",
                "right": outer && side === "right",
                "inner-horizontal": !outer && horizontal,
                "inner-vertical": !outer && !horizontal,
            }[button];
            if (wanted) targets.push({ index, side });
        });
    });
    return targets;
}

const sideValue = (info, { index, side }) => info.map.cells[index].node.attrs[SIDE_ATTRIBUTE[side]];
const isShown = (info, target) => sideValue(info, target) !== "none";

// Save new values for some cell sides. Two cells share every inside line, so the cell on the
// other side of the line gets the same value: the line then looks the same from both cells.
function setSides(editor, info, targets, value, extra = {}) {
    const changes = new Map(); // cell index -> new attributes
    const change = (index, attributes) => changes.set(index, { ...(changes.get(index) || {}), ...attributes });
    targets.forEach(({ index, side }) => {
        change(index, { [SIDE_ATTRIBUTE[side]]: value });
        neighbours(info.map, info.map.cells[index], side).forEach((other) => {
            change(other, { [SIDE_ATTRIBUTE[OPPOSITE[side]]]: value });
        });
    });
    info.chosen.forEach((index) => change(index, extra));
    editor.chain().focus().command(({ tr }) => {
        changes.forEach((attributes, index) => {
            const cell = info.map.cells[index];
            tr.setNodeMarkup(info.tableStart + cell.offset, null, { ...cell.node.attrs, ...attributes });
        });
        return true;
    }).run();
}

// Set one attribute on every selected cell
function setOnCells(editor, info, attributes) {
    editor.chain().focus().command(({ tr }) => {
        info.chosen.forEach((index) => {
            const cell = info.map.cells[index];
            tr.setNodeMarkup(info.tableStart + cell.offset, null, { ...cell.node.attrs, ...attributes });
        });
        return true;
    }).run();
}

// The value every selected cell shares for an attribute, or undefined when they differ
function shared(info, read) {
    const values = new Set(info.chosen.map((index) => read(info.map.cells[index].node.attrs)));
    return values.size === 1 ? [...values][0] : undefined;
}

// The border color in use in the selection (new borders get this color too)
function currentBorderColor(info) {
    for (const index of info.chosen) {
        const attrs = info.map.cells[index].node.attrs;
        for (const side of SIDES) {
            const value = attrs[SIDE_ATTRIBUTE[side]];
            if (value && value !== "none") return value;
        }
    }
    return null;
}

// ---------------------------------------------------------------- lists in several cells

// The first and last text position inside a cell
function textRange(cell, pos) {
    let from = null;
    let to = null;
    cell.descendants((node, offset) => {
        if (!node.isTextblock) return true;
        const start = pos + 1 + offset + 1;
        if (from === null) from = start;
        to = start + node.content.size;
        return false;
    });
    return from === null ? null : { from, to };
}

// Turn a list on or off in each selected cell on its own (a list cannot cross cells).
// Returns false when the selection is not whole cells, so the normal list command can run.
export function toggleListInCells(editor, listType, toggleCommand) {
    const { selection } = editor.state;
    if (!isCellSelection(selection)) return false;
    const cells = [];
    selection.forEachCell((node, pos) => cells.push({ node, pos }));
    const inList = ({ node }) => node.childCount > 0 && [...Array(node.childCount).keys()].every((i) => node.child(i).type.name === listType);
    const turnOn = !cells.every(inList);
    const anchor = selection.$anchorCell.pos;
    const head = selection.$headCell.pos;

    let chain = editor.chain().focus();
    // From the last cell to the first, so the positions of the cells still to do stay right
    [...cells].sort((a, b) => b.pos - a.pos).forEach((cell) => {
        if (inList(cell) === turnOn) return;
        const range = textRange(cell.node, cell.pos);
        if (!range) return;
        chain = chain.setTextSelection(range)[toggleCommand]();
    });
    // Select the same cells again
    chain.command(({ tr, commands }) => commands.setCellSelection({
        anchorCell: tr.mapping.map(anchor),
        headCell: tr.mapping.map(head),
    })).run();
    return true;
}

// ---------------------------------------------------------------- the toolbar on the page

// Border icons are Iskren's own SVG files in assets/Icons. They are loaded once and put
// in the page as SVG, with their dark grey changed to the text color, so they follow the theme.
async function loadIcon(name) {
    try {
        const response = await fetch(new URL(`../assets/Icons/${name}.svg`, import.meta.url));
        if (!response.ok) return "";
        return (await response.text())
            .replace(/(fill|stroke)="#292929"/gi, '$1="currentColor"')
            .replace(/(fill|stroke)="#7A7A7A"/gi, '$1="currentColor" $1-opacity="0.45"')
            // Every icon file names its clip path the same way; give each a unique name in the page
            .replace(/clip0_/g, `${name}-clip0_`)
            .replace(/stroke0_/g, `${name}-stroke0_`);
    } catch {
        return "";
    }
}

function swatch(group, color) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cell-swatch";
    button.setAttribute("role", "menuitemradio");
    button.dataset.group = group;
    button.dataset.value = color;
    if (color !== "default") button.dataset.color = color; // gives it the quote color variables
    const label = COLOR_LABELS[color] || color;
    button.setAttribute("aria-label", group === "fill" ? `${label} background` : `${label} border`);
    button.dataset.tooltip = label;
    return button;
}

export function setupTableToolbar(editor, placeMenu, { formats }) {
    const toolbar = document.querySelector(".cell-toolbar");
    const styleMenu = document.querySelector("#cell-style-menu");
    const valignMenu = document.querySelector("#cell-valign-menu");
    const alignMenu = document.querySelector("#align-menu");
    const listMenu = document.querySelector("#list-menu");
    const tagMenu = document.querySelector("#tag-menu");
    if (!toolbar || !styleMenu || !valignMenu) return;

    const buttons = {};
    toolbar.querySelectorAll("[data-cell-command]").forEach((button) => (buttons[button.dataset.cellCommand] = button));

    // Fill colors, border buttons and border colors
    const fillGrid = styleMenu.querySelector('[data-group="fill"]');
    const borderGrid = styleMenu.querySelector('[data-group="border"]');
    const borderColorGrid = styleMenu.querySelector('[data-group="border-color"]');
    QUOTE_COLORS.forEach((color) => {
        fillGrid.append(swatch("fill", color));
        borderColorGrid.append(swatch("border-color", color));
    });
    BORDER_BUTTONS.forEach(({ name, icon, label }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cell-border-button";
        button.dataset.border = name;
        button.setAttribute("aria-label", label);
        button.dataset.tooltip = label;
        borderGrid.append(button);
        loadIcon(icon).then((svg) => (button.innerHTML = svg));
    });

    // Keep the cell selection while the toolbar and its menus are used
    [toolbar, styleMenu, valignMenu].forEach((element) => {
        element.addEventListener("mousedown", (event) => event.preventDefault());
    });

    // ---- actions

    function borders(button) {
        const info = selectedCells(editor.state);
        if (!info) return;
        const targets = borderTargets(info, button);
        if (!targets.length) return;
        // All of them showing: turn them off. Otherwise turn them on, in the color already used.
        const allShown = targets.every((target) => isShown(info, target));
        setSides(editor, info, targets, allShown ? "none" : currentBorderColor(info));
    }

    function borderColor(color) {
        const info = selectedCells(editor.state);
        if (!info) return;
        const targets = borderTargets(info, "all").filter((target) => isShown(info, target));
        setSides(editor, info, targets, color === "default" ? null : color);
    }

    function fill(color) {
        const info = selectedCells(editor.state);
        if (info) setOnCells(editor, info, { fill: color === "default" ? null : color });
    }

    function verticalAlign(value) {
        const info = selectedCells(editor.state);
        if (info) setOnCells(editor, info, { verticalAlign: value === "top" ? null : value });
    }

    // The eraser: back to a plain cell (no fill, normal borders, text at the top)
    function clearStyle() {
        const info = selectedCells(editor.state);
        if (!info) return;
        setSides(editor, info, borderTargets(info, "all"), null, { fill: null, verticalAlign: null });
    }

    styleMenu.addEventListener("click", (event) => {
        if (!editor.isEditable) return;
        const item = event.target.closest(".cell-swatch, .cell-border-button");
        if (!item) return;
        if (item.dataset.border) borders(item.dataset.border);
        else if (item.dataset.group === "fill") fill(item.dataset.value);
        else borderColor(item.dataset.value);
        // The menu stays open, so several changes can be made in a row
    });

    valignMenu.addEventListener("click", (event) => {
        const item = event.target.closest("[data-valign]");
        if (!item || !editor.isEditable) return;
        verticalAlign(item.dataset.valign);
        valignMenu.hidePopover();
    });

    toolbar.addEventListener("click", (event) => {
        const button = event.target.closest("[data-cell-command]");
        if (!button || !editor.isEditable) return;
        const command = button.dataset.cellCommand;
        if (formats[command]) return formats[command].run();
        if (command === "clear") return clearStyle();
        // The other buttons open a menu below them (the menu itself opens with popovertarget)
        const menu = { style: styleMenu, align: alignMenu, list: listMenu, valign: valignMenu, tag: tagMenu }[command];
        if (menu) {
            // 8px from the toolbar's edge (not the button's), below it or above it when there is no room
            const box = button.getBoundingClientRect();
            const bar = toolbar.getBoundingClientRect();
            placeMenu(menu, bar.bottom + 8, box.left, "start", bar.top - 8);
        }
    });

    // The chevron of a menu button points up while its menu is open
    [[styleMenu, "style"], [alignMenu, "align"], [listMenu, "list"], [valignMenu, "valign"], [tagMenu, "tag"]].forEach(([menu, command]) => {
        if (!menu) return;
        menu.addEventListener("toggle", (event) => {
            buttons[command]?.classList.toggle("is-open", event.newState === "open" && !toolbar.hidden);
        });
    });

    // ---- showing, placing and refreshing the toolbar

    function selectionBox() {
        const info = selectedCells(editor.state);
        if (!info) return null;
        let box = null;
        // The column grips sit just above the first row: keep clear of them there
        const gap = info.rect.top === 0 ? 28 : 8;
        info.chosen.forEach((index) => {
            const element = editor.view.nodeDOM(info.tableStart + info.map.cells[index].offset);
            if (!element || !element.getBoundingClientRect) return;
            const rect = element.getBoundingClientRect();
            box = box
                ? { left: Math.min(box.left, rect.left), top: Math.min(box.top, rect.top), right: Math.max(box.right, rect.right), bottom: Math.max(box.bottom, rect.bottom) }
                : { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
        });
        return box && { ...box, gap };
    }

    function hide() {
        if (toolbar.hidden) return;
        toolbar.hidden = true;
        [styleMenu, valignMenu].forEach((menu) => menu.matches(":popover-open") && menu.hidePopover());
    }

    let frame = 0;
    function place() {
        frame = 0;
        const box = editor.isEditable && !document.body.classList.contains("table-dragging") ? selectionBox() : null;
        if (!box) return hide();
        toolbar.hidden = false;
        const bar = document.querySelector(".main-top");
        const barBottom = bar ? bar.getBoundingClientRect().bottom : 0;
        const height = toolbar.offsetHeight;
        const width = toolbar.offsetWidth;
        // Above the cells, clear of the column grips; below them when there is no room above
        let top = box.top - box.gap - height;
        if (top < barBottom + 8) top = box.bottom + 8;
        const left = Math.max(16, Math.min(box.left, window.innerWidth - width - 16));
        toolbar.style.top = `${Math.round(top)}px`;
        toolbar.style.left = `${Math.round(left)}px`;
        // Off screen (scrolled away): hide it
        if (box.bottom < barBottom || box.top > window.innerHeight) toolbar.hidden = true;
    }

    function schedulePlace() {
        if (!frame) frame = requestAnimationFrame(place);
    }

    // Copy the icon of the current choice from a menu onto its button
    function showCurrent(button, menu, fallback) {
        if (!button || !menu) return;
        const item = menu.querySelector('[aria-checked="true"]') || menu.querySelector(fallback);
        const icon = item && item.querySelector(".menu-item-icon");
        const shown = item ? item.dataset.align || item.dataset.list || item.dataset.valign || "" : "";
        if (icon && button.dataset.shown !== shown) {
            button.dataset.shown = shown;
            button.querySelector(".toolbar-current-icon").innerHTML = icon.innerHTML;
        }
    }

    function refresh() {
        const info = selectedCells(editor.state);
        if (!info) return;
        ["bold", "italic", "underline", "strike"].forEach((name) => {
            buttons[name]?.setAttribute("aria-pressed", formats[name].active());
        });
        // Text position menu: the choice all selected cells share
        const valign = shared(info, (attrs) => attrs.verticalAlign || "top");
        valignMenu.querySelectorAll("[data-valign]").forEach((item) => item.setAttribute("aria-checked", item.dataset.valign === valign));
        // The align and list menus are shared with the top toolbar, which keeps their checks up to date
        showCurrent(buttons.align, alignMenu, '[data-align="left"]');
        showCurrent(buttons.list, listMenu, '[data-list="bullet"]');
        showCurrent(buttons.valign, valignMenu, '[data-valign="top"]');
        buttons.list?.setAttribute("aria-pressed", Boolean(listMenu?.querySelector('[aria-checked="true"]')));

        // Color and border menu
        const fillValue = shared(info, (attrs) => attrs.fill || "default");
        fillGrid.querySelectorAll(".cell-swatch").forEach((item) => item.setAttribute("aria-checked", item.dataset.value === fillValue));
        const shownTargets = borderTargets(info, "all").filter((target) => isShown(info, target));
        const colors = new Set(shownTargets.map((target) => sideValue(info, target) || "default"));
        const colorValue = colors.size === 1 ? [...colors][0] : undefined;
        borderColorGrid.querySelectorAll(".cell-swatch").forEach((item) => item.setAttribute("aria-checked", item.dataset.value === colorValue));
        borderGrid.querySelectorAll("[data-border]").forEach((item) => {
            const targets = borderTargets(info, item.dataset.border);
            item.disabled = targets.length === 0;
            item.setAttribute("aria-pressed", targets.length > 0 && targets.every((target) => isShown(info, target)));
        });
    }

    editor.on("transaction", () => {
        // Runs after the top toolbar has updated the shared align and list menus
        queueMicrotask(refresh);
        schedulePlace();
    });
    document.addEventListener("scroll", schedulePlace, true);
    window.addEventListener("resize", schedulePlace);
    document.addEventListener("table-drag", schedulePlace);
}
