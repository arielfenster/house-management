// Sends changes made offline as soon as possible, from any page (PWA-007/008, D37).
export default defineNuxtPlugin(() => {
  useShoppingOutbox().startAutoFlush()
  useTaskOutbox().startAutoFlush()
})
