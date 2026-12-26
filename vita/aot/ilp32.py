"""Adapted from threert/Lockdown 2e93bef. Post-patches tsn-generated C (macOS host) into an ARMv7 PS Vita ELF translation unit."""

import re
import sys

src_path = sys.argv[1]
dst_path = sys.argv[2]

with open(src_path, "r", encoding="utf-8") as f:
    c = f.read()

# 1. Strip optional desktop link-set defines (ICU/NET/OSSL) and enable multi-unit build against libtsn2_rt_vita.a
for flag in ("#define TSN2_ICU 1\n", "#define TSN2_NET 1\n", "#define TSN2_OSSL 1\n"):
    c = c.replace(flag, "")

c = "#define TSN2_MULTI 1\n" + c
c = c.replace('#include "tsn2_node.h"', '#include "tsn2_vita_host.h"')

# 2. Convert Mach-O __DATA,tsn2_* section attributes to ELF tsn2_* section names
c = c.replace('section("__DATA,tsn2_', 'section("tsn2_')

# 2b. Fix 32-bit ILP32 closure environment capture array `TsnV *C_[N]`:
#     tsn's mir_capval stores 64-bit NaN-boxed `TsnV` values via `C_[i] = (TsnV *)(uintptr_t)vX`,
#     which truncates upper 32 bits (including 0xFFFC<<48 tags) when `sizeof(TsnV *) == 4`.
#     Widen `C_` to 64-bit `TsnV C_[N]` so both 32-bit cell pointers and 64-bit TsnV values round-trip intact.
c, n_cdecl = re.subn(
    r"^(\s*)TsnV \*C_\[(\d+)\];$", r"\1TsnV C_[\2];", c, flags=re.MULTILINE
)
c, n_cval = re.subn(
    r"\bC_\[(\d+)\] = \(TsnV \*\)\(uintptr_t\)([a-zA-Z0-9_]+)",
    r"C_[\1] = (TsnV)(\2)",
    c,
)
c, n_cptr = re.subn(
    r"\bC_\[(\d+)\] = (?!\(TsnV\))([a-zA-Z0-9_]+)", r"C_[\1] = (TsnV)(uintptr_t)(\2)", c
)

# 3. 32-bit ARM ELF cannot relocate a 32-bit pointer + 64-bit NaN-box tag in static .data initializers.
#    Defer `static TsnV g_xxx = ((uint64_t)(uintptr_t)&...);` to the first lines of tsn_walk_boot().
deferred_inits = []
pat = re.compile(
    r"^static TsnV (g_[0-9a-f]+) = (\(\(uint64_t\)\(uintptr_t\)&[^\n;]+\));$",
    re.MULTILINE,
)


def repl_static_obj(m):
    var_name, expr = m.group(1), m.group(2)
    deferred_inits.append(f"  {var_name} = {expr};")
    return f"static TsnV {var_name} = TSN2_UNDEF;"


c = pat.sub(repl_static_obj, c)

# 4. Turn main() into tsn_walk_boot(int argc, char **argv, void *outer_stack_base) and keep heap/microtasks alive
old_main = "__attribute__((hot)) int main(int argc, char **argv) {\n  tsn2_gc_stack_base(__builtin_frame_address(0));"
init_block = "\n".join(deferred_inits)
new_main = (
    "__attribute__((hot)) int tsn_walk_boot(int argc, char **argv, void *outer_stack_base) {\n"
    "  tsn2_gc_stack_base(outer_stack_base ? outer_stack_base : __builtin_frame_address(0));\n"
    + (init_block + "\n" if init_block else "")
)
assert old_main in c, "Could not locate tsn main() prologue in generated C"
c = c.replace(old_main, new_main, 1)

old_exit = "  return tsn2_exit();\n}"
new_exit = (
    "  tsn2_ticks_and_rejections();\n  if (tsn2_pend) tsn2_uncaught();\n  return 0;\n}"
)
assert c.rstrip().endswith(old_exit), (
    "Could not locate return tsn2_exit() epilogue in generated C"
)
idx = c.rfind(old_exit)
c = c[:idx] + new_exit + "\n"

with open(dst_path, "w", encoding="utf-8") as f:
    f.write(c)

print(
    f"[patch-tsn-vita] Wrote {dst_path} ({len(c) / (1024 * 1024):.2f} MiB, "
    f"{len(deferred_inits)} deferred static TsnV relocs, {n_cdecl} C_[] widened: {n_cval} val + {n_cptr} cell captures)"
)
