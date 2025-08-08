"use client"

import * as React from "react"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTheme } from "next-themes"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { Plus, X, TrendingUp, RefreshCw, Loader2, Info, List, ArrowUp, CheckCircle2, LockKeyhole, Trash2, Moon, Sun } from 'lucide-react'
import { ChartContainer, ChartTooltip } from "@/components/ui/chart"
import { Line, LineChart, ResponsiveContainer, XAxis, YAxis, CartesianGrid } from "recharts"

type RangeKey = "1d" | "5d" | "1mo" | "6mo" | "1y" | "5y"
type ViewMode = "detailed" | "simplified"

type StockPoint = { t: number; date: string; close: number }
type StockSeries = { symbol: string; range: RangeKey; points: StockPoint[]; fetchedSymbol?: string }
type SymbolState = { loading: boolean; error?: string; data?: StockSeries }

const DEFAULT_SYMBOLS = ["AAPL", "NVDA"]
const RANGE_OPTIONS: RangeKey[] = ["1d", "5d", "1mo", "6mo", "1y", "5y"]
const STORAGE_SYMBOLS = "stock-tracker:symbols"
const STORAGE_TIER = "stock-tracker:tier"
const MAGIC_PHRASE = "JEKI GANTENG"
const BASE_CAP = 4
const PRO_CAP = 12

const PALETTE = ["#16a34a", "#ea580c", "#9333ea", "#0891b2", "#b91c1c", "#7c3aed", "#059669", "#a16207", "#0ea5e9", "#0f766e"]

function getColorForSymbol(symbol: string) {
  const sum = symbol.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
  return PALETTE[sum % PALETTE.length]
}
function formatXAxis(dateISO: string) {
  const d = new Date(dateISO)
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}
function formatPrice(value?: number) {
  if (value == null || Number.isNaN(value)) return "-"
  const abs = Math.abs(value)
  const fraction = abs < 1 ? 4 : 2
  return new Intl.NumberFormat(undefined, { minimumFractionDigits: fraction, maximumFractionDigits: fraction }).format(value)
}
function PriceTooltipContent(props: any) {
  const { active, payload, label } = props
  if (!active || !payload || !payload.length) return null
  const val = payload[0]?.value as number | undefined
  return (
    <div className="rounded-md border bg-white p-2 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="text-xs text-neutral-500 dark:text-neutral-400">
        {typeof label === "string" ? new Date(label).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric" }) : ""}
      </div>
      <div className="font-mono tabular-nums text-sm font-semibold">{formatPrice(val)}</div>
    </div>
  )
}

export default function StockTracker({
  initialSymbols = DEFAULT_SYMBOLS,
  initialRange = "1y" as RangeKey,
}: {
  initialSymbols?: string[]
  initialRange?: RangeKey
} = {}) {
  const [symbols, setSymbols] = useState<string[]>(initialSymbols)
  const [timeRange, setTimeRange] = useState<RangeKey>(initialRange)
  const [newSymbol, setNewSymbol] = useState("")
  const [series, setSeries] = useState<Record<string, SymbolState>>({})
  const [lastUpdated, setLastUpdated] = useState<number | null>(null)
  const [hovered, setHovered] = useState<Record<string, { date: string; close: number } | null>>({})
  const [isIndexOpen, setIsIndexOpen] = useState(false)
  const [showBackToTop, setShowBackToTop] = useState(false)
  const [flash, setFlash] = useState<Record<string, boolean>>({})
  const [pendingScroll, setPendingScroll] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>("detailed")

  // Tier unlock state
  const [unlocked12, setUnlocked12] = useState<boolean>(false)
  const [unlockOpen, setUnlockOpen] = useState(false)
  const [hardCapOpen, setHardCapOpen] = useState(false)
  const [unlockInput, setUnlockInput] = useState("")
  const [pendingAddSymbol, setPendingAddSymbol] = useState<string | null>(null)

  // Clear-all confirm (non-native dialog)
  const [clearOpen, setClearOpen] = useState(false)

  // Theme toggle
  const { theme, setTheme, systemTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({})

  // Hydrate from localStorage
  useEffect(() => {
    try {
      const rawSymbols = localStorage.getItem(STORAGE_SYMBOLS)
      if (rawSymbols) {
        const parsed = JSON.parse(rawSymbols)
        if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) {
          const normalized = Array.from(new Set(parsed.map((s) => s.trim().toUpperCase()).filter(Boolean)))
          if (normalized.length) setSymbols(normalized)
        }
      }
      const rawTier = localStorage.getItem(STORAGE_TIER)
      if (rawTier === "pro") setUnlocked12(true)
    } catch {}
    setMounted(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Persist changes
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SYMBOLS, JSON.stringify(symbols))
    } catch {}
  }, [symbols])
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TIER, unlocked12 ? "pro" : "base")
    } catch {}
  }, [unlocked12])

  // Navbar states
  useEffect(() => {
    function onScroll() {
      setShowBackToTop(window.scrollY > 120)
    }
    onScroll()
    window.addEventListener("scroll", onScroll)
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  // Fetch data per symbol with per-card isolation
  useEffect(() => {
    let ignore = false
    async function load() {
      setSeries((prev) => {
        const next: Record<string, SymbolState> = {}
        symbols.forEach((sym) => {
          next[sym] = { loading: true, error: undefined, data: prev[sym]?.data }
        })
        return next
      })
      const results = await Promise.all(
        symbols.map(async (symbol) => {
          try {
            const url = `/api/stocks/${encodeURIComponent(symbol)}?range=${encodeURIComponent(timeRange)}`
            const res = await fetch(url)
            if (!res.ok) {
              const msg = await res.text()
              return { symbol, error: res.status === 404 ? "Kode saham tidak ditemukan" : msg }
            }
            const json = (await res.json()) as StockSeries
            return { symbol, data: json as StockSeries }
          } catch (e: any) {
            return { symbol, error: e?.message || `Terjadi kesalahan untuk ${symbol}` }
          }
        })
      )
      if (ignore) return
      const nextState: Record<string, SymbolState> = {}
      let anySuccess = false
      for (const { symbol, data, error } of results) {
        if (data) {
          nextState[symbol] = { loading: false, data }
          anySuccess = true
        } else {
          nextState[symbol] = { loading: false, error: error || "Tidak ada data" }
        }
      }
      setSeries(nextState)
      if (anySuccess) setLastUpdated(Date.now())
    }
    load()
    return () => {
      ignore = true
    }
  }, [symbols, timeRange])

  // Auto-scroll to newly added card
  useEffect(() => {
    if (!pendingScroll) return
    const sym = pendingScroll
    const el = cardRefs.current[sym]
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" })
      setFlash((prev) => ({ ...prev, [sym]: true }))
      window.setTimeout(() => setFlash((prev) => ({ ...prev, [sym]: false })), 1200)
      setPendingScroll(null)
    } else {
      const t = window.setTimeout(() => {
        const el2 = cardRefs.current[sym]
        if (el2) {
          el2.scrollIntoView({ behavior: "smooth", block: "start" })
          setFlash((prev) => ({ ...prev, [sym]: true }))
          window.setTimeout(() => setFlash((prev) => ({ ...prev, [sym]: false })), 1200)
          setPendingScroll(null)
        }
      }, 150)
      return () => window.clearTimeout(t)
    }
  }, [pendingScroll, series, symbols])

  const canAddBase = useMemo(() => {
    const val = newSymbol.trim().toUpperCase()
    return val.length > 0 && !symbols.includes(val)
  }, [newSymbol, symbols])

  const currentCap = unlocked12 ? PRO_CAP : BASE_CAP

  function addSymbolInternal(val: string) {
    setSymbols((prev) => [...prev, val])
    setNewSymbol("")
    setPendingScroll(val)
  }

  function addSymbol() {
    const val = newSymbol.trim().toUpperCase()
    if (!val || symbols.includes(val)) return

    if (symbols.length >= currentCap) {
      if (!unlocked12) {
        // Show unlock dialog (non-native)
        setPendingAddSymbol(val)
        setUnlockOpen(true)
      } else {
        // Already unlocked but at/over 12: show hard-cap dialog (non-native)
        setHardCapOpen(true)
      }
      return
    }
    addSymbolInternal(val)
  }

  function removeSymbol(sym: string) {
    setSymbols((prev) => prev.filter((s) => s !== sym))
    setSeries((prev) => {
      const cp: Record<string, SymbolState> = { ...prev }
      delete cp[sym]
      return cp
    })
    setHovered((prev) => {
      const cp = { ...prev }
      delete cp[sym]
      return cp
    })
    setFlash((prev) => {
      const cp = { ...prev }
      delete cp[sym]
      return cp
    })
  }

  function refresh() {
    setSymbols((prev) => [...prev])
  }

  function lastPriceFor(symbol: string) {
    const pts = series[symbol]?.data?.points
    if (!pts || pts.length === 0) return undefined
    return pts[pts.length - 1].close
  }

  function scrollToCard(sym: string) {
    const el = cardRefs.current[sym]
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" })
      setFlash((prev) => ({ ...prev, [sym]: true }))
      window.setTimeout(() => setFlash((prev) => ({ ...prev, [sym]: false })), 1200)
    }
  }

  function doClearAll() {
    setIsIndexOpen(false)
    setSymbols([])
    setSeries({})
    setHovered({})
    setFlash({})
    setPendingScroll(null)
  }

  const anyLoading = Object.values(series).some((s) => s.loading)
  const effectiveTheme = theme === "system" ? systemTheme : theme

  return (
    <TooltipProvider>
      <div className="space-y-6">
        <header className="sticky top-0 z-10 flex flex-col gap-3 border-b bg-[hsl(0,0%,98%)]/90 px-0 py-3 backdrop-blur-sm dark:bg-neutral-900/80 sm:flex-row sm:items-center sm:justify-between">
          <div className="px-1">
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
              <TrendingUp className="h-6 w-6 text-emerald-600" />
              {"JekiStock - Vibing"}
            </h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">Pantau harga penutupan saham per rentang waktu.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 px-1">
            {/* Mobile index opener */}
            <Sheet open={isIndexOpen} onOpenChange={setIsIndexOpen}>
              <SheetTrigger asChild>
                <Button variant="outline" className="gap-2 sm:hidden">
                  <List className="h-4 w-4" />
                  {"Daftar Saham"}
                </Button>
              </SheetTrigger>
              <SheetContent side="bottom" className="space-y-3">
                <SheetHeader>
                  <SheetTitle>{"Daftar Saham"}</SheetTitle>
                </SheetHeader>
                <div className="grid grid-cols-2 gap-2">
                  {symbols.map((sym) => {
                    const lp = hovered[sym]?.close ?? lastPriceFor(sym)
                    return (
                      <button
                        key={sym}
                        onClick={() => {
                          setIsIndexOpen(false)
                          setTimeout(() => scrollToCard(sym), 50)
                        }}
                        className="flex items-center justify-between rounded-md border bg-white px-3 py-2 text-left text-sm shadow-sm transition hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:bg-neutral-800"
                      >
                        <span className="flex items-center gap-2">
                          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: getColorForSymbol(sym) }} />
                          <span className="font-medium text-neutral-800 dark:text-neutral-100">{sym}</span>
                        </span>
                        <span className="font-mono text-xs tabular-nums text-neutral-600 dark:text-neutral-400">{formatPrice(lp)}</span>
                      </button>
                    )
                  })}
                </div>
              </SheetContent>
            </Sheet>

            {/* Compact add form in navbar when scrolled */}
            {showBackToTop && (
              <div className="flex items-center gap-2">
                <Input
                  placeholder={`Tambah simbol (${symbols.length}/${currentCap})`}
                  value={newSymbol}
                  onChange={(e) => setNewSymbol(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && canAddBase) addSymbol()
                  }}
                  className="h-9 w-[56vw] max-w-[300px] sm:w-[280px]"
                />
                <Button onClick={addSymbol} disabled={!canAddBase} className="h-9 bg-emerald-600 hover:bg-emerald-700">
                  {"Tambah"}
                </Button>
              </div>
            )}

            {/* View mode toggle */}
            <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as ViewMode)}>
              <TabsList className="grid h-9 grid-cols-2">
                <TabsTrigger value="detailed">Detailed</TabsTrigger>
                <TabsTrigger value="simplified">Simplified</TabsTrigger>
              </TabsList>
            </Tabs>

            {/* Theme toggle */}
            {mounted && (
              <Button
                variant="outline"
                size="icon"
                onClick={() => setTheme(effectiveTheme === "dark" ? "light" : "dark")}
                aria-label="Toggle dark mode"
                title="Toggle dark mode"
              >
                {effectiveTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </Button>
            )}

            <Button variant="outline" onClick={refresh} className="gap-2">
              {anyLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {"Refresh"}
            </Button>
            <Button variant="destructive" onClick={() => setClearOpen(true)} className="gap-2">
              <Trash2 className="h-4 w-4" />
              {"Hapus Semua"}
            </Button>
          </div>
        </header>

        {/* Add form at top section */}
        <section className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <div className="flex w-full items-center gap-2">
            <Input
              placeholder={`Tambah simbol (misal: TLKM atau TLKM.JK) — ${symbols.length}/${currentCap}`}
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canAddBase) addSymbol()
              }}
              className="h-10"
            />
            <Button onClick={addSymbol} disabled={!canAddBase} className="h-10 gap-2 bg-emerald-600 hover:bg-emerald-700">
              <Plus className="h-4 w-4" />
              {"Tambah"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {RANGE_OPTIONS.map((r) => (
              <Button
                key={r}
                variant={timeRange === r ? "default" : "outline"}
                className={cn(
                  "h-9",
                  timeRange === r ? "bg-emerald-600 text-white hover:bg-emerald-700" : "border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-900"
                )}
                onClick={() => setTimeRange(r)}
              >
                {r.toUpperCase()}
              </Button>
            ))}
          </div>
        </section>

        {/* Clickable chips to scroll to a card */}
        <section aria-label="Symbols" className="flex flex-wrap gap-2">
          {symbols.length === 0 ? (
            <div className="inline-flex items-center gap-2 rounded-md border border-dashed border-neutral-300 px-3 py-2 text-sm text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              <Info className="h-4 w-4" />
              {"Belum ada simbol. Tambahkan simbol untuk mulai."}
            </div>
          ) : (
            symbols.map((symbol) => (
              <div
                key={symbol}
                className="group flex items-center gap-2 rounded-full bg-neutral-100 px-2 py-1.5 dark:bg-neutral-800"
                style={{ borderLeft: `6px solid ${getColorForSymbol(symbol)}` }}
              >
                <button
                  type="button"
                  onClick={() => scrollToCard(symbol)}
                  className="rounded-full px-2 text-sm font-medium text-neutral-800 underline-offset-4 hover:underline dark:text-neutral-100"
                  title={`Scroll ke ${symbol}`}
                >
                  {symbol}
                </button>
                <button
                  aria-label={`Hapus ${symbol}`}
                  className="inline-flex rounded-full p-0.5 text-neutral-500 transition-colors hover:bg-neutral-200 hover:text-neutral-700 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-neutral-100"
                  onClick={() => removeSymbol(symbol)}
                  title={`Hapus ${symbol}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </section>

        {/* Detailed vs Simplified */}
        {viewMode === "detailed" ? (
          <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {symbols.map((symbol) => {
              const state = series[symbol]
              const color = getColorForSymbol(symbol)
              const pts = state?.data?.points
              const lastPrice = pts?.length ? pts[pts.length - 1].close : undefined
              const displayPrice = hovered[symbol]?.close ?? lastPrice

              return (
                <Card
                  key={`${symbol}-${timeRange}-d`}
                  ref={(el) => {
                    cardRefs.current[symbol] = el
                  }}
                  id={`card-${symbol}`}
                  className={cn(
                    "scroll-mt-24 transition-shadow",
                    flash[symbol] ? "ring-2 ring-emerald-500 ring-offset-1 ring-offset-white dark:ring-offset-neutral-900" : ""
                  )}
                >
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
                        <span className="text-base font-semibold tracking-tight">{symbol}</span>
                        <span className="ml-3 font-mono text-sm tabular-nums text-neutral-900 dark:text-neutral-100 md:text-base">
                          {formatPrice(displayPrice)}
                        </span>
                      </span>
                      {state?.loading ? (
                        <span className="inline-flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {"Memuat..."}
                        </span>
                      ) : state?.error ? (
                        <span className="text-xs text-red-600">{"Gagal memuat"}</span>
                      ) : lastUpdated ? (
                        <span className="text-xs text-neutral-500 dark:text-neutral-400">
                          {"Update: "}
                          {new Date(lastUpdated).toLocaleTimeString()}
                        </span>
                      ) : null}
                    </CardTitle>
                    <CardDescription className="text-xs text-neutral-500 dark:text-neutral-400">
                      {"Rentang: "}
                      {timeRange.toUpperCase()}{" "}
                      {state?.data?.fetchedSymbol && state.data.fetchedSymbol !== symbol ? (
                        <span className="text-neutral-400 dark:text-neutral-500">{"• Sumber: "}
                          {state.data.fetchedSymbol}
                        </span>
                      ) : null}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-2">
                    {state?.error ? (
                      <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700/40 dark:bg-red-950/40">
                        {"Kode saham tidak ditemukan"}
                      </div>
                    ) : !state?.data ? (
                      <div className="flex h-[260px] items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
                        {"Menyiapkan grafik..."}
                      </div>
                    ) : state.data.points.length === 0 ? (
                      <div className="flex h-[260px] items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
                        {"Tidak ada data untuk ditampilkan."}
                      </div>
                    ) : (
                      <ChartContainer className="h-[260px] w-full" config={{ close: { label: "Close", color } }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart
                            data={state.data.points.map((p) => ({ date: p.date, close: p.close }))}
                            margin={{ left: 8, right: 12, top: 8, bottom: 8 }}
                            onMouseMove={(st: any) => {
                              if (st?.isTooltipActive && st?.activePayload?.length) {
                                const p = st.activePayload[0]
                                const val = p?.value as number | undefined
                                const date = (p?.payload?.date as string) || ""
                                if (val != null) setHovered((prev) => ({ ...prev, [symbol]: { date, close: val } }))
                              }
                            }}
                            onMouseLeave={() => setHovered((prev) => ({ ...prev, [symbol]: null }))}
                          >
                            <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="#e5e7eb" />
                            <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={28} tickFormatter={formatXAxis} stroke="#9ca3af" />
                            <YAxis
                              width={56}
                              tickLine={false}
                              axisLine={false}
                              stroke="#9ca3af"
                              tickFormatter={(v) => Intl.NumberFormat(undefined, { notation: "compact" }).format(v as number)}
                            />
                            <ChartTooltip cursor={false} content={<PriceTooltipContent />} />
                            <Line type="monotone" dataKey="close" stroke="var(--color-close)" strokeWidth={2} dot={false} isAnimationActive={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </ChartContainer>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </section>
        ) : (
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {symbols.map((symbol) => {
              const state = series[symbol]
              const color = getColorForSymbol(symbol)
              const price = lastPriceFor(symbol)
              return (
                <Card
                  key={`${symbol}-${timeRange}-s`}
                  ref={(el) => {
                    cardRefs.current[symbol] = el
                  }}
                  id={`card-${symbol}`}
                  className={cn(
                    "scroll-mt-24 transition-shadow",
                    flash[symbol] ? "ring-2 ring-emerald-500 ring-offset-1 ring-offset-white dark:ring-offset-neutral-900" : ""
                  )}
                >
                  <CardContent className="p-3">
                    {state?.error ? (
                      <div className="rounded border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700 dark:border-red-700/40 dark:bg-red-950/40">
                        {"Kode saham tidak ditemukan"}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                          <span className="text-sm font-medium text-neutral-800 dark:text-neutral-100">{symbol}</span>
                        </span>
                        <span className="font-mono text-base tabular-nums text-neutral-900 dark:text-neutral-100 md:text-lg">
                          {formatPrice(price)}
                        </span>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </section>
        )}

        {showBackToTop && (
          <Button
            size="icon"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="fixed bottom-4 right-4 z-20 h-11 w-11 rounded-full bg-neutral-900 text-white shadow-lg hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-white"
            aria-label="Kembali ke atas"
            title="Kembali ke atas"
          >
            <ArrowUp className="h-5 w-5" />
          </Button>
        )}
      </div>

      {/* Unlock Dialog for going beyond 4 */}
      <Dialog
        open={unlockOpen}
        onOpenChange={(o) => {
          setUnlockOpen(o)
          if (!o) setUnlockInput("")
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <LockKeyhole className="h-5 w-5" />
              {"Udah Batas Maksimal 4 nih"}
            </DialogTitle>
            <DialogDescription className="text-neutral-600 dark:text-neutral-400">
              {'Tapi Coba Ketik "Jeki Ganteng"'} {"biar kebuka batas sampai 12."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Input autoFocus placeholder={'Ketik: "Jeki Ganteng"'} value={unlockInput} onChange={(e) => setUnlockInput(e.target.value)} />
            <p
              className={cn(
                "text-sm",
                unlockInput.trim().toUpperCase() === MAGIC_PHRASE ? "text-emerald-700 dark:text-emerald-400" : "text-neutral-500 dark:text-neutral-400"
              )}
            >
              {unlockInput.trim().toUpperCase() === MAGIC_PHRASE ? "Frase benar! Batas dinaikkan ke 12." : "Masukkan frase rahasia persis seperti contoh."}
            </p>
          </div>
          <DialogFooter className="flex items-center justify-between gap-2">
            <Button variant="outline" onClick={() => { setUnlockOpen(false); setUnlockInput(""); setPendingAddSymbol(null) }}>
              {"Batal"}
            </Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700"
              disabled={unlockInput.trim().toUpperCase() !== MAGIC_PHRASE}
              onClick={() => {
                setUnlocked12(true)
                setUnlockOpen(false)
                const sym = pendingAddSymbol
                setUnlockInput("")
                setPendingAddSymbol(null)
                if (sym) {
                  if (symbols.length < PRO_CAP && !symbols.includes(sym)) addSymbolInternal(sym)
                  else setHardCapOpen(true)
                }
              }}
            >
              <CheckCircle2 className="mr-2 h-4 w-4" />
              {"Unlock ke 12"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hard Cap Dialog for going beyond 12 */}
      <Dialog open={hardCapOpen} onOpenChange={setHardCapOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-amber-700 dark:text-amber-400">
              {"Iyaiyaiyaaa jeki emang ganteng, tapi udah 12 aja maksimal yaa"}
            </DialogTitle>
            <DialogDescription className="text-neutral-600 dark:text-neutral-400">{"#TeamMahiMahi"}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button className="bg-amber-600 hover:bg-amber-700" onClick={() => setHardCapOpen(false)}>
              {"Close"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Clear All Dialog (non-native) */}
      <Dialog open={clearOpen} onOpenChange={setClearOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-red-700 dark:text-red-400">{"Hapus semua kode saham?"}</DialogTitle>
            <DialogDescription className="text-neutral-600 dark:text-neutral-400">
              {"Tindakan ini akan menghapus seluruh daftar ("}{symbols.length}{") dan tidak bisa di-undo."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex items-center justify-between gap-2">
            <Button variant="outline" onClick={() => setClearOpen(false)}>{"Batal"}</Button>
            <Button
              variant="destructive"
              onClick={() => {
                doClearAll()
                setClearOpen(false)
              }}
            >
              {"Hapus Semua"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  )
}
