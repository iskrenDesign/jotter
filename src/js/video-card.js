import { Node } from "./vendor/tiptap.js";

// In the app, use Tauri's fetch (not blocked by CORS); in the browser, the normal one
const fetchUrl = window.__TAURI__?.http?.fetch ?? fetch;

// Which platform is this link from? (null = not a video link)
export function videoProvider(text) {
    try {
        const { hostname } = new URL(text);
        if (hostname.endsWith("youtube.com") || hostname === "youtu.be") return "youtube";
        if (hostname.endsWith("vimeo.com")) return "vimeo";
    } catch {
        // Not a valid link
    }
    return null;
}

// Ask the platform for the thumbnail and title
const oembedUrls = {
    youtube: (url) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`,
    vimeo: (url) => `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`,
};

// The YouTube video id from any kind of YouTube link (watch, youtu.be, shorts, embed)
function youtubeId(url) {
    try {
        const link = new URL(url);
        if (link.hostname === "youtu.be") return link.pathname.slice(1).split("/")[0] || null;
        if (link.searchParams.get("v")) return link.searchParams.get("v");
        const match = link.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/);
        return match ? match[1] : null;
    } catch {
        return null;
    }
}

// YouTube's oEmbed has no description, so read it from the video page's
// <meta name="description">. Works in the app; in a plain browser CORS blocks it
// and the card simply shows no description.
async function youtubeDescription(url) {
    const id = youtubeId(url);
    if (!id) return "";
    try {
        const response = await fetchUrl(`https://www.youtube.com/watch?v=${encodeURIComponent(id)}&hl=en`, {
            // Skips the cookie consent page shown in the EU (ignored where not allowed)
            headers: { Cookie: "SOCS=CAI" },
        });
        if (!response.ok) return "";
        const html = await response.text();
        const page = new DOMParser().parseFromString(html, "text/html");
        const meta = page.querySelector('meta[name="description"], meta[property="og:description"]');
        return meta?.getAttribute("content")?.trim() || "";
    } catch {
        return "";
    }
}

export async function getVideoInfo(url, provider) {
    try {
        const response = await fetchUrl(oembedUrls[provider](url));
        if (!response.ok) throw new Error("No video info");
        const data = await response.json();
        const description = provider === "youtube"
            ? await youtubeDescription(url)
            : (data.description || "").trim();
        return { thumbnail: data.thumbnail_url, title: data.title, description, provider };
    } catch {
        return { thumbnail: null, title: url, description: "", provider };
    }
}

// Left, center or right on the page. Used by pictures. Video cards keep the value
// so older notes don't lose it, but a card now always fills the whole row.
export const blockAlign = {
    align: {
        default: "center",
        parseHTML: (element) => element.getAttribute("data-align") || "center",
        renderHTML: (attributes) => (attributes.align === "center" ? {} : { "data-align": attributes.align }),
    },
};

// The video card block: a full-width link card with the thumbnail on the left and
// the platform icon, title, description and link on the right
export const VideoCard = Node.create({
    name: "videoCard",
    group: "block",
    atom: true,

    addAttributes() {
        return {
            url: { default: null },
            thumbnail: { default: null },
            title: { default: "" },
            description: { default: "" },
            provider: { default: null },
            ...blockAlign,
        };
    },

    parseHTML() {
        return [{
            tag: "figure[data-video-card]",
            getAttrs: (element) => ({
                url: element.dataset.url,
                thumbnail: element.querySelector("img")?.getAttribute("src") || null,
                // Notes saved before this change keep the title in a <figcaption>
                title: element.querySelector(".video-card-title, figcaption")?.textContent || "",
                description: element.querySelector(".video-card-description")?.textContent || "",
                provider: element.dataset.provider || videoProvider(element.dataset.url),
            }),
        }];
    },

    renderHTML({ node }) {
        const { url, thumbnail, title, description, align } = node.attrs;
        const provider = node.attrs.provider || videoProvider(url) || "";

        const text = [
            "div", { class: "video-card-text" },
            ["span", { class: "video-card-icon", "data-provider": provider, "aria-hidden": "true" }],
            ["div", { class: "video-card-title" }, title || url || ""],
        ];
        if (description) text.push(["div", { class: "video-card-description" }, description]);
        text.push(["div", { class: "video-card-url" }, url || ""]);

        const content = [];
        if (thumbnail) content.push(["img", { class: "video-card-thumbnail", src: thumbnail, alt: "" }]);
        content.push(text);

        return [
            "figure",
            {
                "data-video-card": "",
                "data-url": url,
                "data-provider": provider,
                "data-align": align === "center" ? null : align,
                class: "video-card",
            },
            ...content,
        ];
    },
});