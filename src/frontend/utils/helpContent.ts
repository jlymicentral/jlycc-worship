import { writable } from "svelte/store"
// Text of the in-app Help guide. English only; bundled, so it works offline.
export interface HelpSection {
  title: string;
  steps: string[];
}

export const helpSections: HelpSection[] = [
  {
    title: "Show: run the service",
    steps: [
      "Press Show at the top.",
      "Click Service to pick or create a project, then add songs and items to it.",
      "Click an item in the list to see its slides.",
      "Press Go Live to send it to the screen. Press it again for the next slide.",
    ],
  },
  {
    title: "Songs: find or add a song",
    steps: [
      "Press Songs at the top.",
      "Search by title, or press New song and paste the lyrics.",
      "Press Add to Service to put it in the project, or Go Live to show it now.",
    ],
  },
  {
    title: "Scripture: show a Bible verse",
    steps: [
      "Press Scripture at the top.",
      "Pick the Bible, book, chapter and verse, or type a reference in the search box.",
      "Click the verse to show it. The live column stays on the right.",
    ],
  },
  {
    title: "Media: pictures and videos",
    steps: [
      "Press Media at the top.",
      "Add a folder or import files.",
      "Click a picture or video to show it.",
    ],
  },
  {
    title: "Live column: what is on screen",
    steps: [
      "Go Live sends the selected slide.",
      "The arrows move to the previous or next slide.",
      "Black hides the screen and Fail-safe shows your backup logo. Press the same button again to go back.",
      "Logo removes the slide and background. Clear removes the slide and overlays.",
    ],
  },
  {
    title: "Auto Fire",
    steps: [
      "When Auto Fire is on, a mouse click on a song in your service or on a Bible verse shows it at once.",
      "Turn it off with the Auto Fire button in the live column if you want to check first.",
      "With it off, nothing is shown until you press Go Live.",
    ],
  },
  {
    title: "Share to musicians (phone)",
    steps: [
      "Press Share to musicians in the live column.",
      "Add your device key the first time, in Settings then Share.",
      "Musicians scan the code or open the link to follow the words and chords.",
      "Stop sharing when the service ends.",
    ],
  },
  {
    title: "Open programme",
    steps: [
      "On the Show tab, press Open programme under the list.",
      "Pick the upcoming programme from app.jlycc.org.",
      "The service order becomes your project. Songs not in your library are listed.",
    ],
  },
  {
    title: "Programme window",
    steps: [
      "Press Programme next to Open programme.",
      "It shows the full order with time, leader, key and notes, plus Now and Next.",
      "Click an item to jump to it. Nothing is shown until you press Go Live.",
      "Drag the title bar to move it, pull the corner to resize, press X to close.",
    ],
  },
  {
    title: "Update",
    steps: [
      "A small card appears when a new version is ready.",
      "Press Update to install it, or Later to carry on.",
      "Updates never restart the app while something is on screen.",
    ],
  },
  {
    title: "Settings",
    steps: [
      "Press the gear button at the top right.",
      "General has language and Auto Fire. Outputs sets up the projector screen.",
      "Connection has phone and tablet remotes.",
    ],
  },
];

export function searchHelp(query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return helpSections.filter((section) => {
    const text = [section.title, ...section.steps].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

// the Windows menu bar opens the guide from its Help menu
export const helpGuideOpen = writable(false)
