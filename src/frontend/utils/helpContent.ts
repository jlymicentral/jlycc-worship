import { writable } from "svelte/store"
import { LAN_CONTROL_FEATURE_ENABLED } from "../../types/featureFlags"
// Text of the in-app Help guide. English only; bundled, so it works offline (0 tokens, no network).
export interface HelpSection {
  title: string;
  steps: string[];
}

export const helpSections: HelpSection[] = [
  {
    title: "1-Minute Quick Start Guide",
    steps: [
      "Use the Service | Live Sermon switch at the top left to move between running the service lineup and following preaching.",
      "Press Help and click 1-Min Quick Guide anytime to replay the short volunteer walkthrough.",
      "Press L for Go Live, B for Black, C for Clear, and F8 for Fail-safe; single-key shortcuts never fire while typing.",
    ],
  },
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
      "Search by title or lyrics, or press New song and paste the lyrics.",
      "Press Add to Service to put it in the project, or Go Live to show it now.",
    ],
  },
  {
    title: "Scripture: show a Bible verse",
    steps: [
      "Five public-domain Bibles ship built in for offline use (KJV, ADB1905, BSB, WEB, RV1909).",
      "Open the Scripture tab, pick a version tab, and type a reference like John 3:16 or a concept/meaning query.",
      "Double-click any verse in the list (or press Enter) to send it live; press 1-9 in Scripture view to jump straight to a verse.",
      "Press Ctrl+B from anywhere to jump to a verse fast; press Tab to toggle Reference/Keyword search.",
    ],
  },
  {
    title: "Default Backgrounds: preview and download loops",
    steps: [
      "Open Media > Default Backgrounds to browse 350 free Creative Commons (CC BY) worship loops.",
      "Click any thumbnail to stream a muted looping preview inside the popup without saving or sending it to any output.",
      "Click Download on loops you want offline, then press Use as background to show them on screen.",
    ],
  },
  {
    title: "Voice verse hold (Autopilot)",
    steps: [
      "Turn on Listen / Autopilot (or press Ctrl+Shift+L to start, Ctrl+Shift+S to stop) so heard Bible references or quoted verses go live automatically.",
      "A heard verse stays on screen (holds) instead of auto-returning to the preacher slide. Press Space or click Back to slide to return.",
      "Say next verse, previous verse, verse N (in the active chapter), next/previous slide, or in KJV / can I get NLT. Add custom voice phrases in Settings.",
      "Paraphrased verses are offered as suggestions only (never auto-shown). Optional toggles in Settings: Follow the reading, Follow sermon decks, Noise cancellation, Input gain, 20s Mic Test, and Sermon language.",
      "Optional: enable Online speech engine (Gemini Live) in Settings with your own Gemini API key for higher Taglish accuracy; offline Nemotron takes over automatically if offline.",
    ],
  },
  {
    title: "Live column: Go Live, Black, Clear, Fail-safe",
    steps: [
      "Go Live (L) sends the selected slide; the arrows move to the previous or next slide.",
      "Black (B) hides the screen and Fail-safe shows your backup logo. Press the same button again to go back.",
      "Logo removes the slide and background. Clear (C) removes the slide and overlays. Shortcuts never fire while typing.",
      "Lock prevents accidental changes to the live output.",
    ],
  },
  {
    title: "Local command words (0 tokens, offline)",
    steps: [
      "In the AI Command box, type next or back to step slides, or black / clear to hide or clear the screen.",
      "Type a Bible reference like John 3:16 or Romans 8:35 to preview, then press Enter to Go Live.",
      "Type a song title to preview that song, or countdown 5 to preview a 5-minute timer.",
      "Type share team to open Team chat with a 6-digit code. All local commands cost 0 tokens.",
    ],
  },
  {
    title: "Team chat",
    steps: [
      "Open Team chat from the toolbar or type share team in the AI Command box.",
      "Share the 6-digit code with media volunteers on the same local network.",
      "Volunteers can message the booth without touching the live projector screen.",
    ],
  },
  {
    title: "Share to musicians (band share)",
    steps: [
      "Press Share to musicians in the live column.",
      "Add your device key the first time, in Settings then Share.",
      "Musicians scan the code or open the link to follow the words and chords on their phone.",
      "Stop sharing when the service ends.",
    ],
  },
  {
    title: "Live Sermon (follow preaching & Bible verses)",
    steps: [
      "Press Live Sermon at the top for a one-screen volunteer view.",
      "Press Start Listening (or Ctrl+Shift+L) to follow Taglish and English preaching word by word (works 100% offline with no time limit, or online with Gemini Live).",
      "Press keys 1 to 9 (or click Present) to show a detected verse, or click Queue to line it up and filter All vs Scriptures.",
      "Uncertain detections are clearly marked and never auto-presented. Press Space when a verse is held to return to the preacher slide; Clear Output keeps your detection history.",
      "Click End Session to archive the service transcript and verses in History, or export to Markdown, Word (.doc), or printable PDF.",
    ],
  },
  {
    title: "How to connect AI (Own Account or Free API Key)",
    steps: [
      "Click Connect AI in the AI Command box to use natural-language commands.",
      "Option 1 (Your Own Account): connect Gemini (Antigravity agy CLI), Claude (claude CLI), or ChatGPT (OpenAI codex CLI via codex login) in read-only, no-tools mode.",
      "Option 2 (Free API Key): connect Google AI Studio or OpenRouter as an automatic fallback.",
      "Without either, My Worship runs in Manual mode (0 tokens) with local commands and this offline guide.",
    ],
  },
  {
    title: "Media: pictures and videos",
    steps: [
      "Press Media at the top.",
      "Add a folder, import files, or pick from Default backgrounds.",
      "Click a picture or video to show it.",
    ],
  },
  {
    title: "Auto Fire",
    steps: [
      "When Auto Fire is on, a mouse click on a song in your service or on a Bible verse shows it at once.",
      "Turn it off in Settings > General if you want to check first.",
      "With it off, nothing is shown until you press Go Live.",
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
  ...(LAN_CONTROL_FEATURE_ENABLED
    ? [
        {
          title: "LAN PCs: control another My Worship PC",
          steps: [
            "LAN Control is OFF by default. Turn it ON in Settings > Connection on both PCs on a trusted church LAN.",
            "Click Open Pairing on the target PC, enter the 6-digit PIN on the other PC, then click Approve on the target PC.",
            "Use one-click buttons to control slides, songs, Bible verses, Black, or Clear, or Revoke trusted PCs anytime.",
            "For full mouse and keyboard sharing across two Windows PCs, install Microsoft Mouse Without Borders (free from Microsoft PowerToys).",
          ],
        },
      ]
    : []),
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

// the Windows menu bar and AI Command manual mode open the guide
export const helpGuideOpen = writable(false)
