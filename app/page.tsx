import StockTracker from "@/components/stock-tracker"
import StickyFooter from "@/components/sticky-footer"

export default function Page() {
  return (
    <main className="min-h-dvh bg-[hsl(0,0%,98%)] pb-20">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 md:py-12">
        <StockTracker />
      </div>
      <StickyFooter/>
    </main>
    
  )
}
