import { NextResponse, type NextRequest } from "next/server"

type RangeKey = "1d" | "5d" | "1mo" | "6mo" | "1y" | "5y"

function inferInterval(range: RangeKey): string {
  switch (range) {
    case "1d":
      return "5m"
    case "5d":
      return "15m"
    case "1mo":
      return "1d"
    case "6mo":
      return "1d"
    case "1y":
      return "1d"
    case "5y":
      return "1wk"
    default:
      return "1d"
  }
}

async function fetchYahoo(symbol: string, range: RangeKey, interval: string) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(
    range,
  )}&interval=${encodeURIComponent(interval)}`
  const res = await fetch(url, {
    headers: { Accept: "application/json,text/plain,*/*" },
    cache: "no-store",
  })
  if (!res.ok) {
    return { ok: false as const, status: res.status, text: await res.text() }
  }
  const data = await res.json()
  const result = data?.chart?.result?.[0]
  const errorDesc = data?.chart?.error?.description
  if (!result) {
    return { ok: false as const, status: 502, text: errorDesc || "No result" }
  }
  const timestamps: number[] = result.timestamp || []
  const closes: (number | null)[] = result.indicators?.quote?.[0]?.close || []
  const points = timestamps
    .map((ts: number, i: number) => {
      const close = closes[i]
      if (close == null || Number.isNaN(close)) return null
      const ms = ts * 1000
      return {
        t: ts,
        date: new Date(ms).toISOString(),
        close: Number(close),
      }
    })
    .filter(Boolean)

  return { ok: true as const, points }
}

export async function GET(req: NextRequest, { params }: { params: { symbol: string } }) {
  const symbolParam = params.symbol?.toUpperCase()
  const { searchParams } = new URL(req.url)
  const range = (searchParams.get("range") || "1y") as RangeKey
  const intervalOverride = searchParams.get("interval")
  const interval = (intervalOverride || inferInterval(range)) as string

  if (!symbolParam) {
    return new NextResponse("Missing symbol", { status: 400 })
  }

  try {
    let fetchedSymbol = symbolParam

    // If user includes a suffix like .JK, use it directly.
    if (symbolParam.includes(".")) {
      const first = await fetchYahoo(fetchedSymbol, range, interval)
      if (!first.ok) {
        // Not found or failed with suffix provided
        const status = first.status === 404 ? 404 : 502
        return NextResponse.json({ error: "NOT_FOUND" }, { status })
      }
      const payload = { symbol: symbolParam, fetchedSymbol, range, interval, points: first.points }
      const response = NextResponse.json(payload)
      response.headers.set("Cache-Control", "public, s-maxage=300, stale-while-revalidate=60")
      return response
    }

    // Try base symbol first (e.g., AAPL)
    const attempt1 = await fetchYahoo(symbolParam, range, interval)
    if (attempt1.ok && attempt1.points.length > 0) {
      const payload = { symbol: symbolParam, fetchedSymbol, range, interval, points: attempt1.points }
      const response = NextResponse.json(payload)
      response.headers.set("Cache-Control", "public, s-maxage=300, stale-while-revalidate=60")
      return response
    }

    // Fallback for Indonesian stocks: .JK (e.g., TLKM.JK)
    fetchedSymbol = `${symbolParam}.JK`
    const attempt2 = await fetchYahoo(fetchedSymbol, range, interval)
    if (attempt2.ok && attempt2.points.length > 0) {
      const payload = { symbol: symbolParam, fetchedSymbol, range, interval, points: attempt2.points }
      const response = NextResponse.json(payload)
      response.headers.set("Cache-Control", "public, s-maxage=300, stale-while-revalidate=60")
      return response
    }

    // If both failed or returned no points, consider it "not found".
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 })
  } catch (e: any) {
    return new NextResponse(e?.message || "Unknown error", { status: 500 })
  }
}
