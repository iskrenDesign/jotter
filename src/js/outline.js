// Page outline, like on Medium: a short line for each heading on the right edge of the window.
// Hover it (or Tab to it) to see the heading names; click one to jump to that section.
// - The section you are reading is highlighted, and follows the scrolling.
// - Lines and names are indented by heading level (Header, Title, Subtitle).
// - Each name has "Copy link to section": paste the link into any page to make a section link.
// - Keyboard: Tab to the outline, Enter or Arrow Down opens it, arrows move, Enter jumps, Esc closes.
// - Shown when the page has 2 or more headings. Never covers the text: the text makes room for it.
import { headingsOf, findHeading, ensureHeadingId } from "./headings.js";
import { pageDirectory, pageLinkHtml, refreshPageLinks, rememberHeadings } from "./page-link.js";

const MIN_HEADINGS = 2;     // fewer headings than this: no outline
const READING_LINE = 32;    // a heading counts as "being read" once it is this far under the toolbar
const JUMP_GAP = 24;        // space left between the toolbar and a heading you jump to
const RAIL_GAP = 12;        // smallest space between the text and the outline
const COPIED_TIME = 1500;   // how long the "copied" tick shows

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const app = document.querySelector(".app");
const scroller = document.querySelector(".main-content");
const pageTop = document.querySelector(".main-top");
const pageBody = document.querySelector(".page-body");
const pageEditor = document.querySelector(".page-editor");
const nav = document.querySelector(".page-outline");
const rail = nav.querySelector(".page-outline-rail");
const panel = nav.querySelector(".page-outline-panel");
const list = nav.querySelector(".page-outline-list");
const status = nav.querySelector(".page-outline-status");
const itemTemplate = document.querySelector("#page-outline-item-template");

// The heading you just jumped to counts as the one being read until you scroll yourself,
// even when it is too near the end of the page to reach the top
let jumpedTo = null;
const forgetJump = () => { jumpedTo = null; };
["wheel", "touchstart", "pointerdown"].forEach((type) => scroller.addEventListener(type, forgetJump, { passive: true }));
document.addEventListener("keydown", forgetJump, true);

// Where the toolbar ends once the page is scrolled (it sticks to the top)
function toolbarBottom() {
    return scroller.getBoundingClientRect().top + pageTop.offsetHeight + (parseFloat(getComputedStyle(pageTop).top) || 0);
}

// Jump to a heading: scroll it to just under the toolbar, then flash it briefly
function scrollToPos(editor, pos, smooth) {
    const element = editor.view.nodeDOM(pos);
    if (!(element instanceof HTMLElement)) return;
    jumpedTo = pos;
    const top = element.getBoundingClientRect().top - toolbarBottom() - JUMP_GAP + scroller.scrollTop;
    scroller.scrollTo({ top: Math.max(0, top), behavior: smooth && !reducedMotion.matches ? "smooth" : "auto" });
    flash(element);
}

// A soft highlight behind the heading. It is drawn next to the text (not on the heading itself),
// so the editor does not notice it.
function flash(element) {
    pageEditor.querySelector(".outline-flash")?.remove();
    const highlight = document.createElement("div");
    highlight.className = "outline-flash";
    highlight.setAttribute("aria-hidden", "true");
    highlight.style.top = `${element.offsetTop}px`;
    highlight.style.height = `${element.offsetHeight}px`;
    pageEditor.append(highlight);
    highlight.addEventListener("animationend", () => highlight.remove());
}

// Scroll to the heading with this id. Returns false when there is no such heading.
export function scrollToHeading(editor, id, { smooth = true } = {}) {
    const heading = findHeading(editor, id);
    if (!heading) return false;
    scrollToPos(editor, heading.pos, smooth);
    return true;
}

// Put a link on the clipboard: as a section link for Jotter, as plain text for other apps
async function copyLink(html, text) {
    try {
        await navigator.clipboard.write([new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([text], { type: "text/plain" }),
        })]);
        return true;
    } catch {
        const onCopy = (event) => {
            event.clipboardData.setData("text/html", html);
            event.clipboardData.setData("text/plain", text);
            event.preventDefault();
        };
        document.addEventListener("copy", onCopy);
        const copied = document.execCommand("copy");
        document.removeEventListener("copy", onCopy);
        return copied;
    }
}

export function setupOutline(editor) {
    let headings = [];
    let signature = "";
    let active = -1;
    let frame = 0;

    const links = () => [...list.querySelectorAll(".page-outline-link")];

    // Build the lines and the names again (only when the headings changed)
    function render() {
        rail.replaceChildren(...headings.map((heading) => {
            const line = document.createElement("span");
            line.className = "page-outline-line";
            line.dataset.level = heading.level;
            return line;
        }));
        list.replaceChildren(...headings.map((heading, index) => {
            const item = itemTemplate.content.firstElementChild.cloneNode(true);
            item.dataset.level = heading.level;
            const link = item.querySelector(".page-outline-link");
            link.dataset.index = index;
            link.textContent = heading.text;
            const copy = item.querySelector(".page-outline-copy");
            copy.dataset.index = index;
            copy.setAttribute("aria-label", `Copy link to ${heading.text}`);
            return item;
        }));
        // A name too long to fit shows in full in a tooltip
        links().forEach((link) => {
            if (link.scrollWidth > link.clientWidth) link.dataset.tooltip = link.textContent;
        });
        active = -1;
    }

    function update() {
        frame = 0;
        headings = editor.isEditable ? headingsOf(editor) : [];
        const shown = headings.length >= MIN_HEADINGS;
        const next = `${shown}\n${headings.map((heading) => `${heading.level}${heading.id}${heading.text}`).join("\n")}`;
        if (next !== signature) {
            if (editor.isEditable) rememberHeadings(pageDirectory.currentId(), headings);
            signature = next;
            jumpedTo = null;
            render();
            refreshPageLinks(); // links to sections of this page show the new heading names
        }
        if (nav.hidden === shown) {
            nav.hidden = !shown;
            app.classList.toggle("has-outline", shown);
            if (!shown) close();
            fitRoom();
        }
        if (shown) showActive();
    }

    function scheduleUpdate() {
        if (!frame) frame = requestAnimationFrame(update);
    }

    // The section being read: the last heading that has scrolled up to the toolbar
    function showActive() {
        const line = toolbarBottom() + READING_LINE;
        let current = 0;
        headings.forEach((heading, index) => {
            const element = editor.view.nodeDOM(heading.pos);
            if (element instanceof HTMLElement && element.getBoundingClientRect().top <= line) current = index;
        });
        // At the very bottom of the page the last section counts as read, even when it is short
        const atBottom = scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
        if (atBottom) current = headings.length - 1;
        const jumped = headings.findIndex((heading) => heading.pos === jumpedTo);
        if (jumped !== -1) current = jumped;
        if (current === active) return;
        active = current;
        [...rail.children].forEach((line, index) => line.classList.toggle("is-active", index === active));
        links().forEach((link, index) => {
            if (index === active) link.setAttribute("aria-current", "location");
            else link.removeAttribute("aria-current");
        });
        // Keep the highlighted name in view, unless the mouse is in the list
        const link = links()[active];
        if (link && !panel.matches(":hover")) {
            const item = link.parentElement;
            if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
            else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
                list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
            }
        }
    }

    // The text never runs under the outline: when they would touch, the text gets narrower
    function fitRoom() {
        if (nav.hidden) {
            pageEditor.style.removeProperty("margin-right");
            return;
        }
        const zoom = pageEditor.currentCSSZoom || 1;
        const current = parseFloat(pageEditor.style.marginRight) || 0;
        const overlap = pageEditor.getBoundingClientRect().right - (rail.getBoundingClientRect().left - RAIL_GAP);
        const room = Math.max(0, current + overlap / zoom);
        if (Math.abs(room - current) < 0.5) return;
        if (room) pageEditor.style.marginRight = `${room}px`;
        else pageEditor.style.removeProperty("margin-right");
    }

    // Opening and closing with the keyboard (the mouse opens it by hovering, in style.css)
    function open() {
        nav.classList.add("is-open");
        rail.setAttribute("aria-expanded", "true");
        (links()[Math.max(active, 0)])?.focus();
    }

    function close({ focusRail = false } = {}) {
        if (!nav.classList.contains("is-open")) return;
        nav.classList.remove("is-open");
        rail.setAttribute("aria-expanded", "false");
        if (focusRail) rail.focus();
    }

    // Jump to a section. From the keyboard the cursor also moves to the end of that heading.
    function jump(index, { withKeyboard = false } = {}) {
        const heading = headings[index];
        if (!heading) return;
        scrollToPos(editor, heading.pos, true);
        if (withKeyboard) {
            close();
            editor.chain().focus(heading.end - 1, { scrollIntoView: false }).run();
        }
    }

    async function copySectionLink(index, button) {
        const heading = headings[index];
        const pageId = pageDirectory.currentId();
        if (!heading || !pageId) return;
        const headingId = ensureHeadingId(editor, heading.pos);
        const { html, text } = pageLinkHtml({ pageId, headingId, headingTitle: heading.text });
        const copied = await copyLink(html, text);
        status.textContent = copied ? "Link copied. Paste it into any page." : "Could not copy the link.";
        if (!copied) return;
        button.classList.add("is-copied");
        button.dataset.tooltip = "Link copied";
        setTimeout(() => {
            button.classList.remove("is-copied");
            button.dataset.tooltip = "Copy link to section";
            status.textContent = "";
        }, COPIED_TIME);
    }

    // Mouse: clicks do not take the focus away from the page, so you can keep typing after a jump
    nav.addEventListener("mousedown", (event) => {
        if (event.button === 0 && event.target.closest("button")) event.preventDefault();
    });

    rail.addEventListener("click", open);
    rail.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            open();
        }
    });

    list.addEventListener("click", (event) => {
        const link = event.target.closest(".page-outline-link");
        const copy = event.target.closest(".page-outline-copy");
        // event.detail is 0 when Enter or Space "clicked" the button
        if (link) jump(Number(link.dataset.index), { withKeyboard: event.detail === 0 });
        if (copy) copySectionLink(Number(copy.dataset.index), copy);
    });

    panel.addEventListener("keydown", (event) => {
        const all = links();
        const index = all.indexOf(document.activeElement.closest(".page-outline-item")?.querySelector(".page-outline-link"));
        const moves = {
            ArrowDown: index + 1,
            ArrowUp: index - 1,
            Home: 0,
            End: all.length - 1,
        };
        if (event.key === "Escape") {
            event.preventDefault();
            close({ focusRail: true });
        } else if (event.key in moves) {
            event.preventDefault();
            all[Math.min(Math.max(moves[event.key], 0), all.length - 1)]?.focus();
        }
    });

    nav.addEventListener("focusout", (event) => {
        if (!nav.contains(event.relatedTarget)) close();
    });

    editor.on("transaction", scheduleUpdate);
    scroller.addEventListener("scroll", () => {
        if (!nav.hidden && !frame) frame = requestAnimationFrame(() => {
            frame = 0;
            showActive();
        });
    }, { passive: true });

    // Make room for the outline again when the window, the zoom or the page width changes
    const refit = () => requestAnimationFrame(fitRoom);
    new ResizeObserver(refit).observe(scroller);
    new MutationObserver(refit).observe(pageBody, { attributes: true, attributeFilter: ["style"] });
    new MutationObserver(refit).observe(app, { attributes: true, attributeFilter: ["class"] });

    update();
}
