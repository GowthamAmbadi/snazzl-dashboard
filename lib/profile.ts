import { z } from "zod";

export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const BIO_MAX = 300;

/** Youngest allowed date of birth (14 years ago) and the oldest (1940), as YYYY-MM-DD. */
export function dobBounds(today: string) {
  const max = `${Number(today.slice(0, 4)) - 14}${today.slice(4)}`;
  return { min: "1940-01-01", max };
}

export const profileSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name").max(120, "Name is too long"),
  job_title: z.string().trim().min(2, "Enter your job title").max(80, "Job title is too long"),
  work_phone: z.string().trim()
    .regex(/^[0-9+() -]{7,20}$/, "Enter a valid phone number (digits, spaces, + and brackets)"),
  bio: z.string().trim().max(BIO_MAX, `Keep the bio under ${BIO_MAX} characters`),
  date_of_birth: z.iso.date("Enter your date of birth"),
});

/** "14 March": a birthday without the year. */
export function birthdayLabel(dob: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(dob + "T00:00:00Z"));
}

export function ageFrom(dob: string, today: string) {
  let age = Number(today.slice(0, 4)) - Number(dob.slice(0, 4));
  if (today.slice(5) < dob.slice(5)) age -= 1;
  return age;
}
