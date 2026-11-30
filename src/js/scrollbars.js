// Sidebar scrollbar like macOS: hidden at rest, shown while the list scrolls,
// then faded out a moment after scrolling stops. The look is in style.css (.sidebar-pages).

const HIDE_DELAY = 800; // how long the bar stays after the last scroll

const list = document.querySelector(".sidebar-pages");
let hideTimer;

list?.addEventListener("scroll", () => {
    list.classList.add("is-scrolling");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => list.classList.remove("is-scrolling"), HIDE_DELAY);
}, { passive: true });
