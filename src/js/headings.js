// Headings in the open page, for the page outline (js/outline.js) and links to a section (js/page-link.js).
//
// A heading that something links to gets a short id, saved in the page as
// <h2 data-heading-id="k3f9a2c1">...</h2>. Links find the heading by this id, so they keep
// working when the heading is renamed or moved. Headings that nothing links to get no id,
// so opening an old page never changes it.

// Every heading with some text, in page order: { pos, end, level, text, id }
export function headingsOf(editor) {
    const headings = [];
    editor.state.doc.descendants((node, pos) => {
        if (node.type.name !== "heading") return true;
        const text = node.textContent.trim();
        if (text) headings.push({ pos, end: pos + node.nodeSize, level: node.attrs.level, text, id: node.attrs.headingId || null });
        return false; // nothing inside a heading is a heading
    });
    return headings;
}

// The first heading with this id (a copied heading can share the id of the original)
export function findHeading(editor, id) {
    if (!id) return null;
    return headingsOf(editor).find((heading) => heading.id === id) || null;
}

// Gives the heading at `pos` its own id (when it has none, or shares one with a heading above it)
// and returns the id. The change is saved with the page like any edit.
export function ensureHeadingId(editor, pos) {
    const node = editor.state.doc.nodeAt(pos);
    if (!node || node.type.name !== "heading") return null;
    const current = node.attrs.headingId;
    if (current && findHeading(editor, current)?.pos === pos) return current;
    const id = crypto.randomUUID().slice(0, 8);
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, headingId: id }));
    return id;
}
