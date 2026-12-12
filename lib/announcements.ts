// Announcements: shared types and constants (server and browser).

export interface Announcement {
  id: string;
  author_id: string | null;
  title: string;
  body: string;
  audience_all: boolean;
  pinned: boolean;
  requires_ack: boolean;
  expires_on: string | null;
  attachment_path: string | null;
  attachment_name: string;
  attachment_type: string;
  created_at: string;
  updated_at: string;
  edited_at: string | null;
}

export const REACTIONS = ["👍", "🎉", "❤️"] as const;
export type Reaction = (typeof REACTIONS)[number];

/** Attachments: pictures and office documents, up to 3 MB (the storage bucket enforces the same). */
export const ATTACHMENT_MAX_BYTES = 3 * 1024 * 1024;
export const ATTACHMENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic",
  pdf: "application/pdf",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export const ATTACHMENT_ACCEPT = Object.keys(ATTACHMENT_TYPES).map((e) => `.${e}`).join(",");
export const isImage = (type: string) => type.startsWith("image/") && type !== "image/heic";

/** Splits text into plain parts and http(s) links, so links can be made clickable safely. */
export function linkify(text: string): { text: string; href?: string }[] {
  const out: { text: string; href?: string }[] = [];
  const re = /https?:\/\/[^\s<>"']+/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: text.slice(last, i) });
    const url = m[0].replace(/[),.;:!?]+$/, "");
    out.push({ text: url, href: url });
    last = i + url.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
