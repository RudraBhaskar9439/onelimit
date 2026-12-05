const BASE_SEPOLIA_ID = 84532;
const BASE_LOG_BLOCKS = 190n;

export async function readLogWindow(client, filter, fromBlock, toBlock) {
  if (fromBlock > toBlock) return [];
  if (client.chain?.id !== BASE_SEPOLIA_ID) {
    return client.getLogs({ ...filter, fromBlock, toBlock });
  }
  const entries = [];
  for (let start = fromBlock; start <= toBlock; start += BASE_LOG_BLOCKS) {
    const end = start + BASE_LOG_BLOCKS - 1n;
    const events = await client.getLogs({
      ...filter, fromBlock: start, toBlock: end < toBlock ? end : toBlock,
    });
    entries.push(...events);
  }
  return entries;
}
