import { env } from "../../config/env";

const money = (value: number) => `$${value.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

function layout(title: string, body: string, cta?: { label: string; href: string }) {
  const button = cta ? `<p style="margin:28px 0"><a href="${env.frontendUrl}${cta.href}" style="background:#d4a24c;color:#111;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${cta.label}</a></p>` : "";
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1c1c1c">
    <h2 style="margin:0 0 4px">Auction House</h2><p style="color:#777;margin:0 0 24px;font-size:13px">Automated notification</p>
    <h3>${title}</h3>${body}${button}
    <p style="color:#999;font-size:12px;margin-top:32px">This is a demo environment. Payments run in Stripe test mode or the labelled simulator.</p></div>`;
}

const strip = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

export interface Email { subject: string; html: string; text: string }
function email(subject: string, html: string): Email { return { subject, html, text: strip(html) }; }

export const templates = {
  winner: (p: { name: string; title: string; amount: number; auctionId: string }) => email(
    `You won: ${p.title}`,
    layout(`Congratulations ${p.name}, you won!`, `<p>Your bid of <b>${money(p.amount)}</b> won <b>${p.title}</b>. We are now charging your saved card. You will receive an invoice as soon as the payment succeeds.</p>`, { label: "View your win", href: `/dashboard/bidder?tab=won` }),
  ),
  invoice: (p: { name: string; title: string; amount: number; auctionId: string; paymentRef: string; paidAt: Date; provider: string }) => email(
    `Invoice: ${p.title}`,
    layout("Invoice and payment receipt", `<table style="width:100%;border-collapse:collapse;font-size:14px">
      <tr><td style="padding:6px 0">Buyer</td><td style="text-align:right">${p.name}</td></tr>
      <tr><td style="padding:6px 0">Item</td><td style="text-align:right">${p.title}</td></tr>
      <tr><td style="padding:6px 0">Auction</td><td style="text-align:right">${p.auctionId}</td></tr>
      <tr><td style="padding:6px 0">Paid</td><td style="text-align:right">${p.paidAt.toISOString().replace("T", " ").slice(0, 16)} UTC</td></tr>
      <tr><td style="padding:6px 0">Payment reference (${p.provider})</td><td style="text-align:right">${p.paymentRef}</td></tr>
      <tr style="border-top:1px solid #ddd;font-weight:bold"><td style="padding:10px 0">Total charged</td><td style="text-align:right">${money(p.amount)}</td></tr>
    </table>`),
  ),
  payout: (p: { name: string; title: string; amount: number; feePercent: number }) => {
    const fee = Math.round(p.amount * p.feePercent) / 100;
    return email(`Payout summary: ${p.title}`, layout("Your item sold and the buyer has paid", `<table style="width:100%;font-size:14px">
      <tr><td style="padding:6px 0">Sale price</td><td style="text-align:right">${money(p.amount)}</td></tr>
      <tr><td style="padding:6px 0">Platform fee (${p.feePercent}%)</td><td style="text-align:right">- ${money(fee)}</td></tr>
      <tr style="font-weight:bold;border-top:1px solid #ddd"><td style="padding:10px 0">Payout to you</td><td style="text-align:right">${money(p.amount - fee)}</td></tr>
    </table><p>Payout is scheduled within 3 business days (demo).</p>`, { label: "Seller dashboard", href: "/dashboard/seller" }));
  },
  paymentFailed: (p: { name: string; title: string; amount: number; reason: string }) => email(
    `Payment failed: ${p.title}`,
    layout("We could not charge your card", `<p>The charge of <b>${money(p.amount)}</b> for <b>${p.title}</b> failed: ${p.reason}.</p><p>Under our terms the item is now offered to the next-highest bidder.</p>`, { label: "Update payment card", href: "/dashboard/bidder?tab=payment" }),
  ),
  offer: (p: { name: string; title: string; amount: number; expiresAt: Date }) => email(
    `Second chance: ${p.title} is available to you`,
    layout(`${p.name}, the winning buyer could not pay`, `<p>You can buy <b>${p.title}</b> for your highest bid of <b>${money(p.amount)}</b>.</p><p>This offer expires at ${p.expiresAt.toISOString().replace("T", " ").slice(0, 16)} UTC.</p>`, { label: "Accept or decline", href: "/dashboard/bidder?tab=offers" }),
  ),
  sellerSoldPending: (p: { name: string; title: string; amount: number }) => email(
    `Sold: ${p.title}`,
    layout("Your auction closed with a winner", `<p><b>${p.title}</b> sold for <b>${money(p.amount)}</b>. We are collecting payment from the buyer and will send a payout summary when it succeeds.</p>`, { label: "Seller dashboard", href: "/dashboard/seller" }),
  ),
  relist: (p: { name: string; title: string; reason: string; suggestions: string[]; suggestedStart: number; auctionId: string }) => email(
    `Relist suggestion: ${p.title}`,
    layout(`${p.title} did not sell`, `<p>${p.reason}</p><ul>${p.suggestions.map((s) => `<li>${s}</li>`).join("")}</ul><p>Suggested new starting price: <b>${money(p.suggestedStart)}</b>.</p>`, { label: "Relist in one click", href: `/dashboard/seller?relist=${p.auctionId}` }),
  ),
};
