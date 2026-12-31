import { checkClient } from './build-client.mjs'

try {
  const result = checkClient()
  if (!result.ok) {
    console.error(result.message)
    process.exitCode = 1
  } else {
    console.log(`client.js 与 client-src 一致（${result.map.ranges.length} 个片段，sha256 ${result.map.digest}）`)
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
