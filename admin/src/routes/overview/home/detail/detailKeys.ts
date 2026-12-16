/** What a click on the overview opens in the details drawer. */
export type DetailKey =
  | `queue:${'wd' | 'dep' | 'pa' | 'sp' | 'ca' | 'mt'}`
  | `metric:${'ngr' | 'ggr' | 'turnover' | 'hold' | 'bonus'}`
  | `cash:${'dep' | 'wd' | 'net'}`
  | `players:${'active' | 'new' | 'ftd' | 'ret'}`
  | 'risk:all'
  | `event:${string}`
  | `product:${'sports' | 'casino' | 'matka'}`
  | `player:${string}`
  | `agent:${string}`
  | `wl:${string}`
