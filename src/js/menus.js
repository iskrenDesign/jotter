const EDGE = 16; // the smallest gap between a menu and the window edge

// Places a popover menu and keeps it inside the window.
// align "start": the menu's left edge goes at x.
// align "end": the menu's right edge goes at x.
// top: where the menu's top edge goes when there is room below.
// flipBottom: where the menu's bottom edge goes when there is no room below
// (usually just above the button that opened it). Without it, the menu moves up
// just enough to fit.
export function placeMenu(menu, top, x, align = "start", flipBottom = null) {
    function place() {
        const width = menu.offsetWidth || parseFloat(getComputedStyle(menu).width);
        const height = menu.offsetHeight;
        const left = align === "end" ? x - width : x;
        const maxLeft = window.innerWidth - width - EDGE;

        let y = top;
        if (height && y + height > window.innerHeight - EDGE) {
            y = flipBottom !== null && flipBottom - height >= EDGE
                ? flipBottom - height
                : window.innerHeight - EDGE - height;
        }

        menu.style.top = `${Math.max(EDGE, y)}px`;
        menu.style.left = `${Math.max(EDGE, Math.min(left, maxLeft))}px`;
    }

    place();
    // A menu opened by a popovertarget button is still hidden at this point, so its
    // height is not known yet. Place it again once it is open, before it is drawn.
    requestAnimationFrame(() => {
        if (menu.matches(":popover-open")) place();
    });
}
