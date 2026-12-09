import { Color } from "./vendor/tiptap.js";

// Fluid tables: "Fit to width" in the table menu makes a table always as wide as the page.
// The table is saved with data-fit="width". Its column widths are still saved in pixels,
// but on the page they are shown as percentages of the page width, so the table grows and
// shrinks with the window, the sidebar and the page width setting, without a scrollbar.
// (It only scrolls when the page is narrower than the smallest the columns can be.)

// The same trick as QuoteColor: a copy of the Color extension, with its own name,
// adds the attribute to tables
export const TableFit = Color.extend({
    name: "tableFit",
    addGlobalAttributes() {
        return [{
            types: ["table"],
            attributes: {
                fit: {
                    default: null,
                    parseHTML: (element) => element.getAttribute("data-fit"),
                    renderHTML: (attributes) => (attributes.fit ? { "data-fit": attributes.fit, style: "width: 100%" } : {}),
                },
            },
        }];
    },
    addCommands() {
        return {};
    },
});

export const isFitTable = (table) => table?.attrs.fit === "width";

// The saved width of every column of the table, or null for a column without one
function savedWidths(table) {
    const widths = [];
    table.firstChild?.forEach((cell) => {
        const span = cell.attrs.colspan || 1;
        for (let i = 0; i < span; i++) widths.push(cell.attrs.colwidth?.[i] || null);
    });
    return widths;
}

// How the editor draws a table. This replaces TipTap's own table view (TableKit option "View"),
// and does the same, plus the percentages for tables that fit the page width.
export class FluidTableView {
    constructor(node, cellMinWidth) {
        this.node = node;
        this.cellMinWidth = cellMinWidth;
        this.dom = document.createElement("div");
        this.dom.className = "tableWrapper";
        this.table = this.dom.appendChild(document.createElement("table"));
        this.colgroup = this.table.appendChild(document.createElement("colgroup"));
        this.drawColumns();
        this.contentDOM = this.table.appendChild(document.createElement("tbody"));
    }

    update(node) {
        if (node.type !== this.node.type) return false;
        this.node = node;
        this.drawColumns();
        return true;
    }

    // Changes to the table and its columns are ours, not the user's typing
    ignoreMutation(mutation) {
        const inside = this.dom.contains(mutation.target);
        const inCells = this.contentDOM.contains(mutation.target);
        return inside && !inCells && ["attributes", "childList", "characterData"].includes(mutation.type);
    }

    drawColumns() {
        const widths = savedWidths(this.node);
        const min = this.cellMinWidth;

        // One <col> for each column
        while (this.colgroup.children.length < widths.length) this.colgroup.append(document.createElement("col"));
        while (this.colgroup.children.length > widths.length) this.colgroup.lastChild.remove();
        const cols = [...this.colgroup.children];

        if (isFitTable(this.node)) {
            // A column without a width (a new one) gets the average width of the others
            const known = widths.filter(Boolean);
            const average = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 100;
            const weights = widths.map((width) => width || average);
            const total = weights.reduce((a, b) => a + b, 0);
            cols.forEach((col, i) => {
                col.style.width = `${(weights[i] / total) * 100}%`;
                col.style.minWidth = "";
            });
            this.table.style.width = "100%";
            this.table.style.minWidth = `${widths.length * min}px`;
            return;
        }

        // Like TipTap: columns in pixels; the table is as wide as its columns
        let total = 0;
        cols.forEach((col, i) => {
            const width = widths[i];
            col.style.width = width ? `${Math.max(width, min)}px` : "";
            col.style.minWidth = width ? "" : `${min}px`;
            total += width || min;
        });
        const allSet = widths.every(Boolean);
        this.table.style.width = allSet ? `${total}px` : "";
        this.table.style.minWidth = allSet ? "" : `${total}px`;
    }
}
