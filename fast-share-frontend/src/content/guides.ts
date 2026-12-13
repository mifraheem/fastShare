// Task pages for search: one real "how do I..." per page, with the tool on the page.
// Keep every claim true to the app (50 MB per file, rooms 50 min + extendable, browser only).
export interface Guide {
  slug: string;
  title: string; // <title>, ~60 chars
  description: string; // meta description, ~155 chars
  h1: string;
  intro: string;
  steps: [string, string][];
  notes: string[];
  faqs: [string, string][];
}

export const SITE_URL = "https://room.ifraheem.dev";

const common: [string, string][] = [
  ["Do I need an account or an app?", "No. FastShare runs in the browser on both devices. There is nothing to install and no sign-up."],
  [
    "What happens to my files afterwards?",
    "Rooms close after 50 minutes unless someone adds time. When a room closes, its messages and files are deleted from our servers.",
  ],
  ["How big can a file be?", "Up to 50 MB per file. You can send several files at once."],
];

export const guides: Guide[] = [
  {
    slug: "send-files-iphone-to-pc",
    title: "Send Files from iPhone to PC Without an App or Cable",
    description:
      "Move photos, videos and documents from your iPhone to a Windows PC in the browser. No app, no cable, no sign-up: drop the file and type a six-character code.",
    h1: "Send files from iPhone to a PC, no app or cable",
    intro:
      "AirDrop only works between Apple devices. To get a photo or a PDF from your iPhone onto a Windows PC, open this page in Safari on the iPhone, drop the file, and open the code on the PC. Both sides just use the browser.",
    steps: [
      ["On your iPhone, tap the box above", "Pick photos from your library or files from the Files app. FastShare creates a room for them."],
      ["Note the six-character code", "It appears as soon as the upload starts. You can also show the QR code or copy the link."],
      ["On the PC, open room.ifraheem.dev and type the code", "The files are in the room. Click one to download it."],
    ],
    notes: [
      "Photos taken in HEIC format arrive as HEIC. Windows 11 opens them in the Photos app.",
      "Going the other way works the same: drop a file on the PC and open the code on the iPhone.",
    ],
    faqs: [
      ["Does this work with iPad and Mac too?", "Yes. Any device with a modern browser can send and receive, including Android, Linux and Chromebooks."],
      ...common,
    ],
  },
  {
    slug: "airdrop-alternative-android-windows",
    title: "AirDrop Alternative for Android, Windows and iPhone",
    description:
      "Share files between Android, iPhone, Windows and Mac like AirDrop, right in the browser. Drop a file, share a six-character code, nothing to install.",
    h1: "An AirDrop alternative that works on every device",
    intro:
      "AirDrop is great until one of the devices isn't an Apple device. FastShare works in any browser: drop a file on one device, enter the code on the other. Android to iPhone, Windows to Android, Mac to Linux all work the same way.",
    steps: [
      ["Drop your files on the sending device", "Or tap to choose them. A room is created for you."],
      ["Share the code", "Read out the six characters, show the QR code, or send the link."],
      ["Open the code on the other device", "Files appear in the room, and you can chat there too."],
    ],
    notes: [
      "Unlike AirDrop, the devices don't need to be near each other or on the same Wi-Fi. Anyone with the code can join from anywhere.",
      "Need it private? Lock the room once everyone is in, or create a private room with a PIN and end-to-end encryption.",
    ],
    faqs: [
      [
        "Is it as fast as AirDrop?",
        "AirDrop sends directly between devices. FastShare goes through the internet, so speed depends on your connection. For photos and documents it usually takes seconds.",
      ],
      ...common,
    ],
  },
  {
    slug: "share-files-without-signup",
    title: "Share Files Without Sign-Up: Instant, Private, Self-Deleting",
    description:
      "Send files to anyone without creating an account. Drop a file, get a code, and the room deletes itself afterwards. Free, in the browser, up to 50 MB per file.",
    h1: "Share files without signing up",
    intro:
      "Most file-sharing sites want an email address before you can send anything. FastShare doesn't ask for one. Drop a file, share the code, and everything is deleted when the room closes.",
    steps: [
      ["Drop your files above", "No email, no password. A room is created as soon as you drop them."],
      ["Send the code or link to the other person", "They can open it on any device, with no account either."],
      ["Let it close on its own", "The room closes after 50 minutes. Add time from inside the room if you need longer."],
    ],
    notes: [
      "Turn on one-time download for a file and it disappears after the first person downloads it.",
      "Private rooms encrypt messages and files in your browser, so even our servers can't read them.",
    ],
    faqs: [
      ["Is it really free?", "Yes. There is no paid plan and no account."],
      ["Who can see my files?", "Only people who have the room's code. You can lock the room so nobody new can join."],
      ...common.slice(1),
    ],
  },
  {
    slug: "send-files-phone-to-laptop",
    title: "Send Files from Phone to Laptop Wirelessly in Seconds",
    description:
      "Get photos and documents from your phone to your laptop without a cable, email or cloud drive. Works with Android, iPhone, Windows, Mac and Linux.",
    h1: "Send files from your phone to your laptop",
    intro:
      "Emailing yourself a photo or plugging in a cable takes longer than it should. Open this page on your phone, drop the file, and type the code on your laptop.",
    steps: [
      ["Open this page on your phone and tap the box", "Choose the photos or files to send."],
      ["Type the code on your laptop", "Go to room.ifraheem.dev on the laptop and enter the six characters."],
      ["Download the files", "Click each file in the room. Images show a preview first."],
    ],
    notes: [
      "Keep the room open on the laptop and anything else you drop on the phone shows up there live, no refresh needed.",
      "It works across networks, so your phone can be on mobile data while the laptop is on Wi-Fi.",
    ],
    faqs: [
      ["Can I send from the laptop to the phone?", "Yes. Drop the file on the laptop and scan the QR code with the phone's camera to open the room."],
      ...common,
    ],
  },
  {
    slug: "share-text-between-devices",
    title: "Copy Text and Links Between Phone and Computer",
    description:
      "Move a link, a note or a password reset code from your phone to your computer, or back, without emailing yourself. Open a room, paste, done.",
    h1: "Copy text and links between your phone and computer",
    intro:
      "There's no shared clipboard between an iPhone and a Windows PC, or between an Android phone and a Mac. A FastShare room works as one: paste text on one device and it appears on the other instantly.",
    steps: [
      ["Start a chat room", "Use the Start a chat room button above. Give it a name if you like."],
      ["Open the same room on your other device", "Type the code or scan the QR code."],
      ["Paste and send", "Text and links show up on both devices right away. Links show a preview."],
    ],
    notes: [
      "The room has a Notes tab too, a shared scratchpad you can both edit.",
      "Don't leave passwords in a room for long. Delete the message, or let the room close and take everything with it.",
    ],
    faqs: [
      ["Can I send images the same way?", "Yes. Paste an image or drop a file into the chat and it shows up for everyone in the room."],
      ...common,
    ],
  },
];

export const guideBySlug = (slug: string) => guides.find((g) => g.slug === slug);
