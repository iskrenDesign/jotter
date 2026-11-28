// Hover tooltips for icon-only buttons: a short label, plus the shortcut when there is one.
// The label comes from data-tooltip, or else aria-label. The shortcut comes from data-shortcut.
// Buttons added later (sidebar pages, folders, table handles) get tooltips too.

const TARGETS = [
    "[data-tooltip]",
    ".icon-button",
    ".toolbar-button",
    ".theme-button",
    ".footer-menu-button",
    ".page-zoom-value",
    ".quote-color-handle",
    ".table-handle",
].join(", ");

const SHOW_DELAY = 500;  // wait before the first tooltip shows
const WARM_TIME = 300;   // moving to another button within this time shows its tooltip at once
const GAP = 8;           // space between the button and the tooltip
const EDGE = 8;          // smallest gap between the tooltip and the window edge

const tooltip = document.createElement("div");
tooltip.className = "tooltip";
tooltip.popover = "manual";       // sits above open menus, and does not close them
tooltip.setAttribute("aria-hidden", "true"); // screen readers already read the aria-label
const labelElement = document.createElement("span");
const shortcutElement = document.createElement("kbd");
shortcutElement.className = "tooltip-shortcut";
tooltip.append(labelElement, shortcutElement);
document.body.append(tooltip);

let current = null;  // the button the tooltip belongs to
let showTimer = null;
let hiddenAt = 0;
let suppressed = null; // a button that was just clicked: no tooltip until the pointer leaves it

function targetOf(element) {
    const target = element?.closest?.(TARGETS);
    if (!target || target.closest(".menu-item")) return null;
    if (target.dataset.tooltip === "") return null; // data-tooltip="" turns it off
    return labelOf(target) ? target : null;
}

function labelOf(target) {
    return target.dataset.tooltip || target.getAttribute("aria-label") || "";
}

function place(target) {
    const box = target.getBoundingClientRect();
    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;

    // Above the button, so the cursor never covers it. Below it only when there is no room above.
    let top = box.top - GAP - height;
    if (top < EDGE) top = box.bottom + GAP;

    let left = box.left + box.width / 2 - width / 2;
    left = Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE));

    tooltip.style.top = `${Math.max(EDGE, top)}px`;
    tooltip.style.left = `${left}px`;
}

function show(target) {
    // No tooltip while the button's own menu is open
    if (target.popoverTargetElement?.matches(":popover-open")) return;
    if (!target.isConnected || target.closest("[hidden]")) return;

    current = target;
    labelElement.textContent = labelOf(target);
    shortcutElement.textContent = target.dataset.shortcut || "";
    shortcutElement.hidden = !target.dataset.shortcut;
    if (!tooltip.matches(":popover-open")) tooltip.showPopover();
    place(target);
}

function hide() {
    clearTimeout(showTimer);
    showTimer = null;
    if (tooltip.matches(":popover-open")) {
        tooltip.hidePopover();
        hiddenAt = Date.now();
    }
    current = null;
}

function schedule(target) {
    clearTimeout(showTimer);
    if (Date.now() - hiddenAt < WARM_TIME || tooltip.matches(":popover-open")) {
        show(target);
        return;
    }
    showTimer = setTimeout(() => show(target), SHOW_DELAY);
}

document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const target = targetOf(event.target);
    if (target === current || target === suppressed) return;
    if (!target) {
        hide();
        return;
    }
    schedule(target);
});

document.addEventListener("pointerout", (event) => {
    const target = targetOf(event.target);
    if (!target || target.contains(event.relatedTarget)) return;
    if (target === suppressed) suppressed = null;
    if (target === current || showTimer) hide();
});

// Clicking a button hides its tooltip until the pointer leaves it
document.addEventListener("pointerdown", (event) => {
    suppressed = targetOf(event.target);
    hide();
}, true);

// Keyboard users see the tooltip when they tab onto a button
document.addEventListener("focusin", (event) => {
    const target = targetOf(event.target);
    if (target && target.matches(":focus-visible")) show(target);
});
document.addEventListener("focusout", (event) => {
    if (targetOf(event.target) === current) hide();
});

document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") hide();
});
document.addEventListener("scroll", hide, true);
window.addEventListener("resize", hide);
window.addEventListener("blur", hide);
