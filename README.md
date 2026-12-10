# Token Radar — pre-token protocols ranked by expected value

![make.fun](https://make.fun/badge/token-radar-01.svg)
![rank](https://make.fun/badge/token-radar-01/masadawasesa-cloud/token-radar/rank.svg)
![reward](https://make.fun/badge/token-radar-01/masadawasesa-cloud/token-radar/reward.svg)

An entry for the make.fun bounty
[Build the best token launch radar](https://make.fun/c/token-radar-01).

The radar ranks 134 pre-token protocols from the sealed snapshot (2026-11-14)
by expected value: TVL × category multiple (peer median market-cap/TVL,
shrunk toward the global median) × growth factor × maturity factor ×
P(launch). Every row carries a bootstrap 90% rank interval and a farm plan
with costs and times. The dashboard states its own limits, including the
measured fact that the model does not beat the house starter's flat 0.25
multiple on the snapshot's tokened protocols.

Run it:

    mkdir -p out
    MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json

Node 22+, standard library only, no network. Deterministic: same snapshot
in, same bytes out.

SPDX-License-Identifier: MIT
