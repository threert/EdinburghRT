#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
VITASDK=${VITASDK:-"$HOME/vitasdk"}
tsn=${TSN_BIN:-"$HOME/.local/bin/tsn"}
home=${TSN_HOME:-"$HOME/.tsn"}
export TSN_NO_TELEMETRY=1 DO_NOT_TRACK=1 TSN_NO_TYPECHECK=1
[[ $("$tsn" --version) == "tsn 0.5.2" ]] || { echo "Expected tsn 0.5.2"; exit 1; }
out=$PWD/out/vita/aot
src=$PWD/vita/aot
mkdir -p "$out" "$out/lib/node"
node vita/aot/bundle.mjs
# The cross-port of tsn 0.5.2 has an ILP32 GC and newlib integration.
# Use only its pinned runtime sources. Never link a prebuilt game or library.
runtime=2e93bef7fd03c271781c541d2bb49d28c9f5c2b9
repo=${LOCKDOWN_ROOT:-"$PWD/../Lockdown-vita-tsn"}
if ! git -C "$repo" cat-file -e "$runtime:vita/rt/tsn2_rt_vita.c" 2>/dev/null; then
  echo "Set LOCKDOWN_ROOT to a checkout of threert/Lockdown containing $runtime" >&2
  exit 1
fi
if [[ ! -e "$out/$runtime" ]]; then
  git -C "$repo" archive "$runtime" vita/rt | tar -xf - -C "$out"
  cp -R "$home/lib/." "$out/lib/"
  python3 - "$out/vita/rt/tsn2_vita_host.h" <<'PY'
import sys,pathlib
p=pathlib.Path(sys.argv[1])
s=p.read_text().split('// Direct C host intrinsics')[0].replace("ux0:/data/Lockdown","app0:")
p.write_text(s+"""
extern TsnV __tsn2_ed_ground(TsnV x,TsnV y);
extern TsnV __tsn2_ed_inside(TsnV x,TsnV y,TsnV r);
extern TsnV __tsn2_ed_register(TsnV fn);
extern TsnV __tsn2_ed_emit(TsnV state);
#endif
""")
PY
  touch "$out/$runtime"
fi
cp "$src/wasi.ts" "$out/lib/node/wasi.ts"
# Recompute the controller bundle before deciding whether the ARM archive
# can be reused. Compiler, intrinsic declarations and target runtime count too.
fingerprint=$(
  { printf '%s\n' "$runtime"
    shasum -a 256 "$tsn" "$out"/walk.js "$src"/{bridge.c,wasi.ts,ilp32.py,build.sh} "$out"/vita/rt/tsn2_vita_host.h
  } | shasum -a 256 | cut -d' ' -f1
)
if [[ -s "$out/libwalk.a" && -f "$out/aot.key" && $(cat "$out/aot.key") == "$fingerprint" ]] &&
   (cd "$out" && shasum -a 256 -sc libwalk.sha256); then
  echo "Current tsn ARM archive $fingerprint"
  exit 0
fi
cp "$home"/{LICENSE-MIT,LICENSE-APACHE,THIRD_PARTY_NOTICES.md} "$out/"
rt=$out/vita/rt
cc=("$VITASDK/bin/arm-vita-eabi-gcc" -c -O3 -fno-math-errno -fno-trapping-math -mcpu=cortex-a9 -mfpu=neon-fp16 -mfloat-abi=hard -D__vita__ -Wno-attributes -I"$rt" -I"$rt/third_party/libregexp" -I"$rt/third_party/llhttp")
cd "$out"
if [[ ! -f rt.o || $runtime -nt rt.o ]]; then
  "${cc[@]}" -O2 "$rt/tsn2_rt_vita.c" -o rt.o
fi
TSN_LIB="$out/lib" TSN_OUT="$out/raw.c" "$tsn" build walk.js
python3 "$src/ilp32.py" raw.c walk.c
grep -q '__tsn2_ed_register(' walk.c || { echo "Missing Vita intrinsic"; exit 1; }
"${cc[@]}" walk.c -o walk.o
"${cc[@]}" "$src/bridge.c" -o bridge.o
"$VITASDK/bin/arm-vita-eabi-ar" rcs libwalk.a bridge.o walk.o rt.o
"$VITASDK/bin/arm-vita-eabi-size" libwalk.a
shasum -a 256 walk.js "$src"/{bridge.c,wasi.ts,ilp32.py,build.sh} > inputs.sha256

shasum -a 256 libwalk.a > libwalk.sha256
printf '%s\n' "$fingerprint" > aot.key
