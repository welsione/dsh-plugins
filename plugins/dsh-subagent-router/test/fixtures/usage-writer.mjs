import { createUsageLedger } from '../../lib/usage-ledger.js'
const [file, id, total] = process.argv.slice(2)
const ledger = createUsageLedger({ file })
const ok = ledger.add({ id, total: Number(total) })
console.log(JSON.stringify({ ok }))
process.exitCode = ok ? 0 : 1