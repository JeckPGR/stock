import Link from "next/link"
import { Instagram } from 'lucide-react'

export default function StickyFooter() {
  return (
    <footer className="fixed inset-x-0 bottom-0 z-30 border-t bg-white/90 backdrop-blur supports-[backdrop-filter]:bg-white/70">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-2">
        <p className="text-sm text-neutral-700">
          {"Created by Jecky / Dzaky Razi"}
        </p>
        <Link
          href="https://instagram.com/dzaky_arrazy"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 text-sm font-medium text-neutral-800 transition-colors hover:text-emerald-700"
          aria-label="Kunjungi Instagram @dzaky_arrazy"
        >
          <Instagram className="h-4 w-4" />
          {"@dzaky_arrazy"}
        </Link>
      </div>
    </footer>
  )
}
