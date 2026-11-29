// Folder icon picker, like Notion's: click a folder's icon to open it. Search by name, jump to a
// category, or press Win + . to use the Windows emoji panel. Remove brings back the folder icon.
import { placeMenu } from "./menus.js";
import { EMOJI_GROUPS } from "./emoji-data.js";

const picker = document.querySelector("#icon-picker");
const searchInput = picker.querySelector(".icon-picker-input");
const removeButton = picker.querySelector(".icon-picker-remove");
const tabs = picker.querySelector(".icon-picker-tabs");
const grid = picker.querySelector(".icon-picker-grid");
const emptyMessage = picker.querySelector(".icon-picker-empty");
const COLUMNS = 8; // emojis per row, keep in step with grid-template-columns in style.css
const emojiPattern = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

let onPick = null; // called with the chosen emoji, or "" for Remove
let built = false;

// The first emoji in the text, kept whole (skin tones and joined emoji like 👩‍💻)
function firstEmoji(text) {
    for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) {
        if (emojiPattern.test(segment)) return segment;
    }
    return "";
}

// The grid and tabs are built the first time the picker opens
function build() {
    built = true;
    for (const group of EMOJI_GROUPS) {
        const emojis = group.emojis.split(";").map((entry) => {
            const space = entry.indexOf(" ");
            return { emoji: entry.slice(0, space), name: entry.slice(space + 1) };
        });

        const section = document.createElement("section");
        section.className = "icon-picker-section";
        const heading = document.createElement("h3");
        heading.className = "icon-picker-heading";
        heading.textContent = group.name;
        const list = document.createElement("div");
        list.className = "icon-picker-emojis";
        for (const { emoji, name } of emojis) {
            const button = document.createElement("button");
            button.className = "icon-picker-emoji";
            button.textContent = emoji;
            button.dataset.name = name;
            button.dataset.tooltip = name[0].toUpperCase() + name.slice(1);
            button.setAttribute("aria-label", name);
            list.append(button);
        }
        section.append(heading, list);
        grid.append(section);

        const tab = document.createElement("button");
        tab.className = "icon-picker-tab";
        tab.textContent = emojis[0].emoji;
        tab.dataset.tooltip = group.name;
        tab.setAttribute("aria-label", group.name);
        tab.addEventListener("click", () => {
            grid.scrollTop = section.offsetTop - grid.offsetTop;
        });
        tabs.append(tab);
    }
}

// The tab of the category at the top of the grid is shown as selected
function markTab() {
    const sections = [...grid.querySelectorAll(".icon-picker-section")];
    let current = 0;
    sections.forEach((section, index) => {
        if (section.offsetTop - grid.offsetTop <= grid.scrollTop + 4) current = index;
    });
    [...tabs.children].forEach((tab, index) => tab.setAttribute("aria-pressed", index === current));
}

function filter() {
    const words = searchInput.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let anyShown = false;
    for (const section of grid.querySelectorAll(".icon-picker-section")) {
        let shown = 0;
        for (const button of section.querySelectorAll(".icon-picker-emoji")) {
            const match = words.every((word) => button.dataset.name.includes(word));
            button.hidden = !match;
            if (match) shown++;
        }
        section.hidden = shown === 0;
        anyShown ||= shown > 0;
    }
    emptyMessage.hidden = anyShown;
    tabs.hidden = words.length > 0; // categories only make sense while not searching
    grid.scrollTop = 0;
    markTab();
}

function pick(emoji) {
    const callback = onPick;
    picker.hidePopover();
    callback?.(emoji);
}

// Opens the picker next to the clicked icon. hasIcon: the folder has an emoji (Remove is enabled).
export function openIconPicker(anchor, hasIcon, callback) {
    if (!built) build();
    onPick = callback;
    searchInput.value = "";
    filter();
    removeButton.disabled = !hasIcon;
    // Nothing to hand focus back to when the picker closes, so no tooltip pops up on the icon
    document.activeElement?.blur();
    picker.showPopover();
    const rect = anchor.getBoundingClientRect();
    placeMenu(picker, rect.bottom + 4, rect.left, "start", rect.top - 4);
    markTab(); // now that the picker is open, its sections have a position
    searchInput.focus();
}

grid.addEventListener("click", (event) => {
    const button = event.target.closest(".icon-picker-emoji");
    if (button) pick(button.textContent);
});

grid.addEventListener("scroll", markTab);

removeButton.addEventListener("click", () => pick(""));

searchInput.addEventListener("input", () => {
    // Win + . puts the emoji in the search box: use it straight away
    const emoji = firstEmoji(searchInput.value);
    if (emoji) {
        pick(emoji);
        return;
    }
    filter();
});

// Enter picks the first match; arrow down moves into the grid
searchInput.addEventListener("keydown", (event) => {
    const first = grid.querySelector(".icon-picker-emoji:not([hidden])");
    if (event.key === "Enter" && first && searchInput.value.trim()) {
        event.preventDefault();
        pick(first.textContent);
    }
    if (event.key === "ArrowDown" && first) {
        event.preventDefault();
        first.focus();
    }
});

// Arrow keys move between emojis; up from the first row goes back to the search box
grid.addEventListener("keydown", (event) => {
    const button = event.target.closest(".icon-picker-emoji");
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }[event.key];
    if (!button || !steps) return;
    event.preventDefault();
    // Rows restart in each category, so up/down move by position within the category
    const visible = [...button.parentElement.querySelectorAll(".icon-picker-emoji:not([hidden])")];
    const index = visible.indexOf(button);
    const next = visible[index + steps];
    if (next) {
        next.focus();
        next.scrollIntoView({ block: "nearest" });
        return;
    }
    // Past the edge of a category: go to the next or previous one
    const sections = [...grid.querySelectorAll(".icon-picker-section:not([hidden])")];
    const sectionIndex = sections.indexOf(button.closest(".icon-picker-section"));
    if (steps > 0 && sections[sectionIndex + 1]) {
        const target = sections[sectionIndex + 1].querySelector(".icon-picker-emoji:not([hidden])");
        target.focus();
        target.scrollIntoView({ block: "nearest" });
    } else if (steps < 0 && sections[sectionIndex - 1]) {
        const others = sections[sectionIndex - 1].querySelectorAll(".icon-picker-emoji:not([hidden])");
        const target = others[others.length - 1];
        target.focus();
        target.scrollIntoView({ block: "nearest" });
    } else if (steps < 0) {
        searchInput.focus();
    }
});

picker.addEventListener("toggle", (event) => {
    if (event.newState === "closed") onPick = null;
});
