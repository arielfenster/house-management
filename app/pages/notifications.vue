<script setup lang="ts">
import { toast } from 'vue-sonner'
import { BellIcon, BellOffIcon, BellRingIcon, CalendarClockIcon, SendIcon } from '@lucide/vue'
import {
  REMINDER_DAY_OPTIONS,
  REMINDER_HOURS,
  formatHour,
  formatMinutes,
  reminderDaysLabel,
  upcomingReminders,
} from '#shared/reminders'
import { ROUTES } from '#shared/routes'
import { dueLabel } from '#shared/task-list'

// Notifications (features/NOTIFICATIONS.md, NOTIF-004/009): this device on/off with a clear status for blocked /
// unsupported / iPhone-not-installed, a test push, the user's reminder defaults (saved right away), and the next
// reminders computed from the household's open dated tasks (no scheduled-notification table, D6).
const { status, busy, refreshStatus, enable, disable, sendTest } = usePushNotifications()
const { settings, pending: settingsPending, error: settingsError, refresh: refreshSettings, save } = useReminderSettings()
const { tasks, today, pending: tasksPending, error: tasksError, refresh: refreshTasks } = useTasks()

onMounted(() => {
  void refreshStatus()
})

async function turnOn() {
  const message = await enable()
  if (message) {
    toast.error(message)
  } else if (status.value === 'on') {
    toast.success('Notifications are on for this device.')
  }
}

async function turnOff() {
  const message = await disable()
  if (message) {
    toast.error(message)
  }
}

async function test() {
  const result = await sendTest()
  if (result.ok) {
    toast.success(result.message)
  } else {
    toast.error(result.message)
  }
}

async function saveSetting(next: Parameters<typeof save>[0]) {
  const message = await save(next)
  if (message) {
    toast.error(message)
  }
}

const dayOptions = computed(() => {
  const days = new Set<number>(REMINDER_DAY_OPTIONS)
  if (settings.value) {
    days.add(settings.value.reminderDaysBefore)
  }
  return [...days].sort((a, b) => a - b).map(d => ({
    value: String(d),
    label: reminderDaysLabel(d),
  }))
})
const hourOptions = REMINDER_HOURS.map(h => ({
  value: String(h),
  label: formatHour(h),
}))

const daysModel = computed({
  get: () => String(settings.value?.reminderDaysBefore ?? 1),
  set: (value: string) => void saveSetting({ reminderDaysBefore: Number(value) }),
})
const hourModel = computed({
  get: () => String(settings.value?.reminderHour ?? 9),
  set: (value: string) => void saveSetting({ reminderHour: Number(value) }),
})

const { userId } = useReminderSettings()
const upcoming = computed(() => {
  const me = settings.value
  if (!me || !userId.value) {
    return []
  }
  return upcomingReminders(
    tasks.value.map(t => ({
      id: t.id,
      title: t.title,
      dueDate: t.dueDate,
      dueTime: t.dueTime,
      remindDaysBefore: t.remindDaysBefore,
      remindHoursBefore: t.remindHoursBefore,
      visibility: t.visibility,
      createdBy: t.createdBy,
      assignedTo: t.assignedTo,
    })),
    {
      userId: userId.value,
      reminderDaysBefore: me.reminderDaysBefore,
      reminderHour: me.reminderHour,
      notificationsEnabled: true,
    },
    today.value,
  )
})

function remindOnText(remindOn: string): string {
  return dueLabel(remindOn, today.value)?.text ?? remindOn
}

function taskPath(taskId: string): string {
  return `${ROUTES.tasks}?task=${encodeURIComponent(taskId)}`
}
</script>

<template>
  <div class="space-y-6 pb-6">
    <PageHeader title="Notifications" />

    <!-- This device -->
    <section aria-labelledby="device-heading" class="space-y-2">
      <h2 id="device-heading" class="text-sm font-medium">
        This device
      </h2>
      <div class="space-y-3 rounded-lg border border-foreground/20 bg-card p-4 shadow-xs" data-testid="push-status" :data-status="status">
        <div v-if="status === 'checking'" class="h-10 rounded bg-muted motion-safe:animate-pulse" aria-busy="true" aria-label="Checking notifications" />

        <template v-else-if="status === 'on'">
          <p class="flex items-start gap-2 text-sm">
            <BellRingIcon class="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span><span class="font-medium">Notifications are on.</span> This device gets reminders even when the app is closed.</span>
          </p>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" :disabled="busy" @click="test">
              <SendIcon />
              Send test notification
            </Button>
            <Button type="button" variant="ghost" size="sm" :disabled="busy" @click="turnOff">
              <BellOffIcon />
              Turn off
            </Button>
          </div>
        </template>

        <template v-else-if="status === 'off'">
          <p class="flex items-start gap-2 text-sm">
            <BellIcon class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>Get a reminder on this device before tasks are due, even when the app is closed.</span>
          </p>
          <Button type="button" :disabled="busy" @click="turnOn">
            <BellIcon />
            {{ busy ? 'Turning on…' : 'Turn on notifications' }}
          </Button>
        </template>

        <p v-else-if="status === 'denied'" class="flex items-start gap-2 text-sm" role="status">
          <BellOffIcon class="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
          <span><span class="font-medium">Notifications are blocked</span> for this site in your browser. Allow them in the browser's site settings, then come back to this page.</span>
        </p>

        <p v-else-if="status === 'ios-install'" class="flex items-start gap-2 text-sm" role="status">
          <BellOffIcon class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>On iPhone and iPad, notifications only work in the installed app. Tap <span class="font-medium">Share</span> → <span class="font-medium">Add to Home Screen</span>, open the app from your home screen, and turn them on here.</span>
        </p>

        <p v-else class="flex items-start gap-2 text-sm" role="status">
          <BellOffIcon class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>This browser can't show notifications. Use Chrome on Android, or the installed app on iPhone.</span>
        </p>
      </div>
    </section>

    <!-- Reminder defaults (profile) -->
    <section aria-labelledby="defaults-heading" class="space-y-2">
      <h2 id="defaults-heading" class="text-sm font-medium">
        When to remind me
      </h2>
      <div class="space-y-4 rounded-lg border border-foreground/20 bg-card p-4 shadow-xs">
        <div v-if="settingsPending && !settings" class="h-24 rounded bg-muted motion-safe:animate-pulse" role="status" aria-busy="true" aria-label="Loading reminder settings" />
        <LoadError v-else-if="settingsError && !settings" what="your reminder settings" @retry="refreshSettings()" />
        <template v-else-if="settings">
          <label class="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              class="mt-0.5 size-4 shrink-0 accent-primary"
              :checked="settings.notificationsEnabled"
              @change="saveSetting({ notificationsEnabled: ($event.target as HTMLInputElement).checked })"
            >
            <span>
              <span class="block font-medium">Remind me about tasks</span>
              <span class="block text-xs text-muted-foreground">On every device where notifications are on. Turn off to pause all reminders.</span>
            </span>
          </label>
          <!-- D43: daily reminders while a task is overdue, until it is completed. -->
          <label class="flex items-start gap-3 text-sm" :class="{ 'opacity-60': !settings.notificationsEnabled }">
            <input
              type="checkbox"
              class="mt-0.5 size-4 shrink-0 accent-primary"
              :checked="settings.overdueRemindersEnabled"
              :disabled="!settings.notificationsEnabled"
              @change="saveSetting({ overdueRemindersEnabled: ($event.target as HTMLInputElement).checked })"
            >
            <span>
              <span class="block font-medium">Remind me every day while a task is overdue</span>
              <span class="block text-xs text-muted-foreground">At the hour below until it is done. A task with a due time also gets one an hour after that time.</span>
            </span>
          </label>
          <div class="grid grid-cols-[1fr_7rem] gap-2">
            <FormSelect id="reminder-days" v-model="daysModel" label="Remind me" :options="dayOptions" />
            <FormSelect id="reminder-hour" v-model="hourModel" label="At" :options="hourOptions" />
          </div>
          <p class="text-xs text-muted-foreground">
            Used for every task with a due date that is assigned to you or to no one. A task can set its own timing in its form. Times are in the household's timezone.
          </p>
        </template>
      </div>
    </section>

    <!-- Upcoming reminders (computed) -->
    <section aria-labelledby="upcoming-heading" class="space-y-2">
      <h2 id="upcoming-heading" class="text-sm font-medium">
        Upcoming reminders
      </h2>
      <ListSkeleton v-if="(tasksPending && !tasks.length) || (settingsPending && !settings)" label="Loading upcoming reminders" :rows="3" row-class="h-12 px-4" trailing />
      <LoadError v-else-if="tasksError" what="your tasks" @retry="refreshTasks()" />
      <EmptyState
        v-else-if="!upcoming.length"
        title="No reminders coming up"
        description="Tasks with a due date that are assigned to you or to no one show up here."
      >
        <CalendarClockIcon />
      </EmptyState>
      <ul v-else aria-label="Upcoming reminders" class="overflow-hidden rounded-lg border border-foreground/20 bg-card shadow-xs" :class="{ 'opacity-60': settings && !settings.notificationsEnabled }">
        <li v-for="reminder in upcoming" :key="reminder.taskId" class="border-b border-foreground/10 last:border-b-0">
          <NuxtLink :to="taskPath(reminder.taskId)" class="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-muted/50">
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm" dir="auto">{{ reminder.title }}</span>
              <span class="block text-xs text-muted-foreground">Due {{ dueLabel(reminder.dueDate, today)?.description.replace(/^Due /, '').toLowerCase() ?? reminder.dueDate }}</span>
            </span>
            <span class="shrink-0 text-end text-xs text-muted-foreground tabular-nums">
              {{ remindOnText(reminder.remindOn) }} · {{ formatMinutes(reminder.hour * 60 + reminder.minute) }}
            </span>
          </NuxtLink>
        </li>
      </ul>
    </section>
  </div>
</template>
