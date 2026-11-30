<script setup lang="ts">
import { LogOutIcon } from '@lucide/vue'
import { DISPLAY_NAME_MAX_LENGTH, displayNameSchema } from '#shared/validation/auth'

// Household + account panel: the only place outside the nav items (your name, invite, install the app, log out).
const open = useAccountSheetOpen()
const { data: household } = useCurrentHousehold()
const { signOut } = useAuth()
const { displayName, renameMe } = useAccount()

async function logOut() {
  open.value = false
  await signOut()
}
</script>

<template>
  <ResponsiveSheet
    v-model:open="open"
    :title="household?.name ?? 'Household'"
    description="Invite members and manage your account."
  >
    <div class="space-y-6 pb-2">
      <!-- FB-007: change your name (what others see on assigned tasks and in filters). -->
      <AccountNameField
        id="account-display-name"
        label="Your name"
        :value="displayName"
        :schema="displayNameSchema"
        :max-length="DISPLAY_NAME_MAX_LENGTH"
        :save="renameMe"
      />
      <HouseholdInvite v-if="household" :household-name="household.name" :invite-code="household.inviteCode" />
      <AccountInstallSection />
      <Button variant="outline" class="w-full" @click="logOut">
        <LogOutIcon />
        Log out
      </Button>
    </div>
  </ResponsiveSheet>
</template>
