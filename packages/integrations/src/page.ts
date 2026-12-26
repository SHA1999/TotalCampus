// The designed version of an email. The plain text always travels with it, for apps that show only text.
export type MailPage = {
  // The name the family sees as the sender.
  sender: string
  html: string
  // Pictures the page shows with src="cid:<name>". They travel inside the email, so nothing is
  // fetched from the school's server and the family's mail app has nothing to block.
  images: { name: string; png: Buffer }[]
}
// A file the family gets with the email.
export type MailFile = { name: string; kind: string; bytes: Buffer }
