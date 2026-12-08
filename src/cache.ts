import { createHash, randomUUID } from "node:crypto"
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import type { EmiNetReport } from "./types"
import { version } from "../package.json"

export function canonicalJson(input: unknown) {
  return JSON.stringify(input, (_, item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item
    const object = item as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(object)
        .sort()
        .map((key) => [key, object[key]]),
    )
  })
}

export function cacheHash(input: unknown) {
  return createHash("sha256").update(canonicalJson(input)).digest("hex")
}

export function netCache(dir: string | false) {
  const stats = { hits: 0, misses: 0 }
  return {
    stats,
    get(input: unknown, compute: () => EmiNetReport) {
      if (dir === false) {
        stats.misses++
        return compute()
      }
      const hash = cacheHash({ version, input })
      const file = join(dir, hash + ".json")
      try {
        const entry = JSON.parse(readFileSync(file, "utf8"))
        if (
          entry?.hash === hash &&
          Array.isArray(entry.result?.harmonics) &&
          Array.isArray(entry.result?.violations)
        ) {
          stats.hits++
          return entry.result as EmiNetReport
        }
      } catch (error) {
        if (
          !(error instanceof SyntaxError) &&
          (error as NodeJS.ErrnoException).code !== "ENOENT"
        )
          throw error
      }
      stats.misses++
      const result = compute()
      mkdirSync(dir, { recursive: true })
      const temporary = join(dir, hash + "." + randomUUID() + ".tmp")
      try {
        writeFileSync(temporary, JSON.stringify({ hash, result }), {
          flag: "wx",
        })
        renameSync(temporary, file)
      } finally {
        rmSync(temporary, { force: true })
      }
      return result
    },
  }
}
