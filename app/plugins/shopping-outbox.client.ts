// Sends shopping changes made offline as soon as possible, from any page (PWA-007, D37).
export default defineNuxtPlugin(() => {
  useShoppingOutbox().startAutoFlush()
})
