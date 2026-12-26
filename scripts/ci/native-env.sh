# Sourced by the native geometry steps. Keep the replay isolated from host evidence.
bin="$PWD/.native-tex/texlive/bin/$1"
tool="$PWD/apps/desktop/src-tauri/resources/rtex"
executable="$tool/bin/rtex"
if [[ "$RUNNER_OS" == Windows ]]; then
  executable="$(cygpath -m "$executable.exe")"
  bin="$(cygpath -m "$bin")"
  tool="$(cygpath -m "$tool")"
fi
export RTEX_EXECUTABLE="$executable"
export LINEAE_RTEX_PATH="$executable"
export RTEX_TEXLIVE_BIN="$bin"
export RTEX_TEXDIR="$tool/share/rtex/tex"
test -f "$executable"
test -f "$RTEX_TEXDIR/rtex-serve.lua"
export TEXMFVAR="$PWD/.native-tex/texlive/texmf-var"
export TEXMFCONFIG="$PWD/.native-tex/texlive/texmf-config"
export TEXMFHOME="$PWD/.native-tex/texlive/texmf-home"
if [[ "$2" == host ]]; then
  export LINEAE_NATIVE_EVIDENCE_DIR="$PWD/artifacts/native-tex/host"
  export LINEAE_NATIVE_TYPE_ONE_PAGE="$RUNNER_TEMP/lineae-native-type-one-pages.json"
  mkdir -p "$LINEAE_NATIVE_EVIDENCE_DIR"
fi
