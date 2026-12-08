#!/bin/sh
# Petalwave para Linux: agrega Petalwave al menú de aplicaciones (no necesita sudo).
# Uso: dejá esta carpeta donde quieras (por ejemplo ~/Aplicaciones/petalwave) y ejecutá ./instalar.sh
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICONS="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/256x256/apps"
mkdir -p "$APPS" "$ICONS"
cp "$DIR/resources/petalwave/build/icon.png" "$ICONS/petalwave.png"
cat > "$APPS/petalwave.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Petalwave
Comment=Reproductor y descargador de música
Exec="$DIR/petalwave" %U
Icon=petalwave
Terminal=false
Categories=AudioVideo;Audio;Player;
StartupWMClass=petalwave
EOF
chmod +x "$APPS/petalwave.desktop"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS" >/dev/null 2>&1 || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q "${ICONS%/256x256/apps}" >/dev/null 2>&1 || true
echo "Listo: Petalwave ya está en el menú de aplicaciones."
if ! command -v python3 >/dev/null 2>&1; then
  echo "Aviso: para YouTube Music hace falta Python 3."
  echo "  CachyOS / Arch:  sudo pacman -S python"
  echo "  Ubuntu / Mint:   sudo apt install python3"
fi
