"use client";

import { ArrowLeft, ArrowRight, Check, ImagePlus, Info, Loader2, Rocket, Sparkles, Trash2, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PageLoading } from "@/components/dashboard-shell";
import { Button } from "@/components/ui/button";
import { Alert, Badge, Card, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { useRequireRole } from "@/context/auth-context";
import { api } from "@/lib/api";
import { cn, money } from "@/lib/utils";

interface DraftResponse {
  draft: { title: string; description: string; category: string; condition: string; detectedAttributes: string[]; confidence: string };
  pricing: { suggestedStartingPrice: number; suggestedReservePrice: number; estimatedValue: { low: number; median: number; high: number }; comparables: Array<{ id: string; title: string; condition: string; soldPrice: number; soldOn: string }>; explanation: string; method: string };
  source: "gemini" | "demo";
  label: string;
}

const CATEGORIES = ["Watches", "Cameras", "Electronics", "Furniture", "Art", "Jewelry", "Collectibles", "Fashion", "Musical Instruments", "Books", "Other"];
const DURATIONS = [{ label: "2 minutes (demo)", value: 120 }, { label: "5 minutes", value: 300 }, { label: "1 hour", value: 3600 }, { label: "1 day", value: 86400 }, { label: "3 days", value: 259200 }];
const STEPS = ["Photos", "Review AI draft", "Schedule & publish"];

/** Convert supported photo formats to a small JPEG before sending them to the API. */
async function resizeImage(file: File): Promise<string> {
  const extension = file.name.split(".").pop()?.toLowerCase();
  const isHeic = ["heic", "heif"].includes(extension ?? "") || /image\/hei[cf]/i.test(file.type);
  let source: Blob = file;
  if (isHeic) {
    const heic2any = (await import("heic2any")).default;
    const converted = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
    source = Array.isArray(converted) ? converted[0]! : converted;
  } else if (!/^image\/(jpeg|png|webp|gif|avif|bmp|x-ms-bmp)$/i.test(file.type)) {
    throw new Error(`${file.name}: use JPEG, PNG, WebP, GIF, AVIF, BMP, HEIC or HEIF.`);
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`${file.name}: could not read this image.`));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(`${file.name}: this image could not be decoded. Try saving it as JPEG or PNG.`));
      img.onload = () => {
        const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(source);
  });
}

function Stepper({ step }: { step: number }) {
  return (
    <ol className="flex items-center gap-2 sm:gap-4">
      {STEPS.map((label, index) => (
        <li key={label} className="flex items-center gap-2 sm:gap-4">
          <span className={cn("flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold", index < step ? "bg-win text-white" : index === step ? "bg-brand text-white ring-4 ring-brand/15" : "bg-slate-200 text-muted")}>
            {index < step ? <Check className="h-4 w-4" /> : index + 1}
          </span>
          <span className={cn("hidden text-sm font-semibold sm:block", index === step ? "text-ink" : "text-muted")}>{label}</span>
          {index < STEPS.length - 1 && <span className="h-px w-6 bg-line sm:w-12" />}
        </li>
      ))}
    </ol>
  );
}

export default function NewListingPage() {
  const { user, loading } = useRequireRole("seller");
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(0);
  const [images, setImages] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [ai, setAi] = useState<DraftResponse | null>(null);
  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<"ai" | "publish" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [priceApplied, setPriceApplied] = useState<"start" | "reserve" | null>(null);
  const [form, setForm] = useState({ title: "", description: "", category: "Other", condition: "", startingPrice: "", reservePrice: "", startMode: "now" as "now" | "later", startTime: "", durationSeconds: 120, maximumExtensions: 5 });

  useEffect(() => { api<{ geminiConfigured: boolean }>("/ai/status").then((s) => setAiEnabled(s.geminiConfigured)).catch(() => setAiEnabled(false)); }, []);

  if (loading || !user) return <PageLoading />;
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  async function addFiles(files: FileList | null) {
    if (!files) return;
    setError(null);
    const selected = [...files].slice(0, Math.max(0, 4 - images.length));
    if (!selected.length) return;
    const next: string[] = [];
    const failures: string[] = [];
    for (const file of selected) {
      try { next.push(await resizeImage(file)); }
      catch (err) { failures.push(err instanceof Error ? err.message : `${file.name}: could not add image.`); }
    }
    if (next.length) setImages((current) => [...current, ...next].slice(0, 4));
    if (failures.length) setError(failures.join(" "));
  }

  async function generate() {
    setBusy("ai"); setError(null);
    try {
      const result = await api<DraftResponse>("/ai/listing-draft", { body: { images, notes } });
      setAi(result);
      set({
        title: result.draft.title, description: result.draft.description, category: result.draft.category, condition: result.draft.condition,
        startingPrice: String(result.pricing.suggestedStartingPrice), reservePrice: String(result.pricing.suggestedReservePrice),
      });
      setPriceApplied(null);
      setReviewed(false);
      setStep(1);
    } catch (err) { setError(err instanceof Error ? err.message : "AI draft failed"); }
    finally { setBusy(null); }
  }

  async function publish() {
    setBusy("publish"); setError(null);
    try {
      const body = {
        title: form.title, description: form.description, category: form.category, condition: form.condition, images,
        startingPrice: Number(form.startingPrice), reservePrice: form.reservePrice ? Number(form.reservePrice) : null,
        durationSeconds: form.durationSeconds, maximumExtensions: form.maximumExtensions, aiGenerated: !!ai,
        ...(form.startMode === "later" && form.startTime ? { startTime: new Date(form.startTime).toISOString() } : {}),
      };
      const { auction } = await api<{ auction: { id: string } }>("/auctions", { body });
      router.replace(`/auctions/${auction.id}`);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not publish"); setBusy(null); }
  }

  const detailsValid = form.title.trim().length >= 4 && form.description.trim().length >= 10 && Number(form.startingPrice) > 0 && (!form.reservePrice || Number(form.reservePrice) >= Number(form.startingPrice));

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <button onClick={() => (step === 0 ? router.push("/dashboard/seller") : setStep(step - 1))} className="mb-6 flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" />{step === 0 ? "Seller dashboard" : "Back"}</button>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-extrabold tracking-tight"><Sparkles className="h-7 w-7 text-ai" />Create a listing</h1>
          <p className="mt-1 text-muted">AI drafts it from your photos. You review and decide.</p>
        </div>
        <Stepper step={step} />
      </div>
      {error && <Alert tone="live" className="mb-6">{error}</Alert>}

      {/* Step 1: photos */}
      {step === 0 && (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <Card className="space-y-6 p-6">
            <div>
              <p className="font-semibold">1. Add photos</p>
              <p className="text-sm text-muted">Up to 4 photos. JPEG, PNG, WebP, GIF, AVIF, BMP, HEIC and HEIF are supported. Photos are converted to JPEG for upload.</p>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {images.map((src, index) => (
                  <div key={index} className="group relative aspect-square overflow-hidden rounded-xl border border-line">
                    <img src={src} alt="" className="h-full w-full object-cover" />
                    <button onClick={() => setImages(images.filter((_, i) => i !== index))} className="absolute right-1.5 top-1.5 rounded-full bg-white/90 p-1.5 text-live opacity-0 shadow transition group-hover:opacity-100" aria-label="Remove"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
                {images.length < 4 && (
                  <button
                    onClick={() => fileInput.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => { e.preventDefault(); void addFiles(e.dataTransfer.files); }}
                    className="flex aspect-square flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-muted transition hover:border-brand hover:bg-brand-soft hover:text-brand"
                  >
                    <ImagePlus className="h-6 w-6" /><span className="text-xs font-semibold">Add photo</span>
                  </button>
                )}
              </div>
              <input ref={fileInput} type="file" accept="image/*,.heic,.heif" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
            </div>
            <Field label="2. Anything the photos don't show? (optional)" hint="e.g. brand, model, age, accessories, defects. The AI will not invent details you don't provide.">
              <Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Omega Seamaster, bought 2019, box and papers included, small scratch on the clasp." />
            </Field>
            <div className="flex flex-wrap gap-3">
              <Button variant="ai" size="lg" loading={busy === "ai"} disabled={images.length === 0 && notes.trim().length < 10} onClick={generate}><Wand2 className="h-4 w-4" />{busy === "ai" ? "Analysing photos…" : "Generate listing with AI"}</Button>
              <Button variant="ghost" size="lg" onClick={() => { setAi(null); setStep(1); }}>Skip and write it myself</Button>
            </div>
            {busy === "ai" && <p className="flex items-center gap-2 text-sm text-ai"><Loader2 className="h-4 w-4 animate-spin" />Reading your photos and comparing with sold items. This takes a few seconds.</p>}
          </Card>
          <Card className="h-fit space-y-4 p-6 text-sm">
            <p className="font-semibold">What the AI does</p>
            <ul className="space-y-2.5 text-muted">
              <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-win" />Writes a title, description and category from your photos</li>
              <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-win" />Notes visible condition and attributes</li>
              <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-win" />Suggests a price from similar sold items</li>
            </ul>
            {aiEnabled === false && <Alert tone="warn" icon={<Info className="h-4 w-4" />}>Gemini isn&apos;t configured, so you&apos;ll get a clearly labelled demo draft from your notes instead of photo analysis.</Alert>}
            {aiEnabled && <Badge tone="ai"><Sparkles className="h-3.5 w-3.5" />Gemini connected</Badge>}
          </Card>
        </div>
      )}

      {/* Step 2: review */}
      {step === 1 && (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <Card className="space-y-5 p-6">
            {ai && <Alert tone={ai.source === "gemini" ? "ai" : "warn"} icon={<Sparkles className="h-5 w-5" />} title={ai.source === "gemini" ? "AI draft ready: please review every field" : "Demo draft (no AI)"}>{ai.label}</Alert>}
            <Field label="Title"><Input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={160} placeholder="Clear, specific title" /></Field>
            <Field label="Description" hint="Be honest about condition. Accurate listings get more bids and fewer disputes.">
              <Textarea rows={7} value={form.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Category"><Select value={form.category} onChange={(e) => set({ category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
              <Field label="Condition"><Input value={form.condition} onChange={(e) => set({ condition: e.target.value })} placeholder="e.g. good - light wear on edges" /></Field>
            </div>
            {ai && ai.draft.detectedAttributes.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-semibold">Detected by AI</p>
                <div className="flex flex-wrap gap-2">{ai.draft.detectedAttributes.map((a) => <Badge key={a} tone="ai">{a}</Badge>)}</div>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Starting price (USD)" hint="Lower starts attract more early bids.">
                <Input type="number" min={1} value={form.startingPrice} onChange={(e) => set({ startingPrice: e.target.value })} />
              </Field>
              <Field label="Reserve price (optional)" hint="Secret minimum. Bidders only see whether it's met." error={form.reservePrice && Number(form.reservePrice) < Number(form.startingPrice) ? "Reserve must be at least the starting price" : undefined}>
                <Input type="number" min={1} value={form.reservePrice} onChange={(e) => set({ reservePrice: e.target.value })} placeholder="No reserve" />
              </Field>
            </div>
            {ai && (
              <label className="flex items-start gap-3 rounded-xl border border-line bg-slate-50 p-4 text-sm">
                <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-indigo-600" />
                <span>I&apos;ve reviewed the AI suggestions and confirm the listing is accurate.</span>
              </label>
            )}
            <div className="flex justify-end">
              <Button size="lg" disabled={!detailsValid || (!!ai && !reviewed)} onClick={() => setStep(2)}>Continue to scheduling <ArrowRight className="h-4 w-4" /></Button>
            </div>
          </Card>

          {ai ? (
            <Card className="h-fit overflow-hidden">
              <div className="border-b border-line bg-gradient-to-r from-violet-50 to-indigo-50 p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-ai">Price suggestion</p>
                <p className="mt-1 text-3xl font-extrabold tabular">{money(ai.pricing.suggestedStartingPrice)}</p>
                <p className="text-sm text-muted">suggested start · est. value {money(ai.pricing.estimatedValue.low)}–{money(ai.pricing.estimatedValue.high)}</p>
                <div className="mt-3 flex gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => { set({ startingPrice: String(ai.pricing.suggestedStartingPrice) }); setPriceApplied("start"); }}>
                    {priceApplied === "start" ? "Start applied" : `Use start ${money(ai.pricing.suggestedStartingPrice)}`}
                  </Button>
                  <Button type="button" size="sm" variant="secondary" onClick={() => { set({ reservePrice: String(ai.pricing.suggestedReservePrice) }); setPriceApplied("reserve"); }}>
                    {priceApplied === "reserve" ? "Reserve applied" : `Use reserve ${money(ai.pricing.suggestedReservePrice)}`}
                  </Button>
                </div>
                <p aria-live="polite" className="mt-2 text-xs text-muted">
                  {priceApplied === "start" ? `Starting price set to ${money(ai.pricing.suggestedStartingPrice)}.`
                    : priceApplied === "reserve" ? `Reserve set to ${money(ai.pricing.suggestedReservePrice)}.`
                      : "Both suggested prices are already filled into the form. Use these buttons to reapply them after editing."}
                </p>
              </div>
              <div className="p-5">
                <p className="mb-2 text-sm font-semibold">Similar sold items</p>
                <ul className="space-y-2">
                  {ai.pricing.comparables.map((c) => (
                    <li key={c.id} className="flex items-start justify-between gap-3 text-sm">
                      <span className="text-ink-soft">{c.title}<span className="block text-xs capitalize text-muted">{c.condition} · sold {c.soldOn}</span></span>
                      <span className="font-semibold tabular">{money(c.soldPrice)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-muted">{ai.pricing.explanation}</p>
              </div>
            </Card>
          ) : (
            <Card className="h-fit p-6 text-sm text-muted">Writing it yourself? Tip: generate an AI draft from step 1 to get a price suggestion based on similar sold items.</Card>
          )}
        </div>
      )}

      {/* Step 3: schedule */}
      {step === 2 && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card className="space-y-6 p-6">
            <div>
              <p className="mb-3 text-sm font-semibold">When should bidding start?</p>
              <div className="grid grid-cols-2 gap-3">
                {(["now", "later"] as const).map((mode) => (
                  <button key={mode} onClick={() => set({ startMode: mode })} className={cn("rounded-xl border-2 p-4 text-left", form.startMode === mode ? "border-brand bg-brand-soft" : "border-line")}>
                    <p className="font-semibold">{mode === "now" ? "Start now" : "Schedule"}</p>
                    <p className="text-xs text-muted">{mode === "now" ? "Goes live immediately" : "Pick a date and time"}</p>
                  </button>
                ))}
              </div>
              {form.startMode === "later" && <Input type="datetime-local" className="mt-3" value={form.startTime} onChange={(e) => set({ startTime: e.target.value })} />}
            </div>
            <div>
              <p className="mb-3 text-sm font-semibold">How long should it run?</p>
              <div className="flex flex-wrap gap-2">
                {DURATIONS.map((d) => (
                  <button key={d.value} onClick={() => set({ durationSeconds: d.value })} className={cn("rounded-full border px-4 py-2 text-sm font-medium", form.durationSeconds === d.value ? "border-ink bg-ink text-white" : "border-line hover:border-slate-400")}>{d.label}</button>
                ))}
              </div>
            </div>
            <Field label="Maximum anti-sniping extensions" hint="Each late bid adds 30 seconds, at most this many times.">
              <Input type="number" min={0} max={50} value={form.maximumExtensions} onChange={(e) => set({ maximumExtensions: Number(e.target.value) })} className="max-w-32" />
            </Field>
            <Button variant="success" size="lg" className="w-full" loading={busy === "publish"} disabled={form.startMode === "later" && !form.startTime} onClick={publish}><Rocket className="h-4 w-4" />{form.startMode === "now" ? "Publish and go live" : "Schedule auction"}</Button>
          </Card>
          <Card className="h-fit overflow-hidden">
            <div className="aspect-[4/3] bg-slate-100">{images[0] ? <img src={images[0]} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-sm text-muted">No photo</div>}</div>
            <div className="space-y-1 p-5">
              <p className="text-xs font-semibold uppercase text-muted">{form.category} · preview</p>
              <p className="font-semibold">{form.title}</p>
              <p className="text-2xl font-bold tabular">{money(Number(form.startingPrice))}</p>
              <p className="text-sm text-muted">{form.reservePrice ? `Reserve ${money(Number(form.reservePrice))} (hidden from bidders)` : "No reserve"}</p>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
