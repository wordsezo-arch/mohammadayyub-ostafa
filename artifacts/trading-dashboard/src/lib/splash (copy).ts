export function removeSplash() {
  const splash = document.getElementById("splash");
  if (splash) {
    splash.style.opacity = "0";
    splash.style.transition = "opacity 0.25s ease";
    setTimeout(() => splash.remove(), 280);
  }
}
