import type { Provider, RequestItem } from './api'
import { ref, shallowRef } from 'vue'
import { api, messageOf, reportLost } from './api'

/** Every open request in the followed repositories, shared so that coming back to the inbox shows them at once. */
export const requests = shallowRef<RequestItem[]>()
export const requestProblems = shallowRef<string[]>([])
export const requestsLoading = ref(false)

export interface Loaded { items: RequestItem[], errors: string[], reconnect: Provider[], verifiedAt: number }

/** `undefined` when the server could not be reached. */
export async function loadRequests(): Promise<Loaded | undefined> {
  requestsLoading.value = true
  try {
    const result = await api<Loaded>('/api/requests')
    requests.value = result.items
    requestProblems.value = result.errors
    reportLost(result.reconnect)
    return result
  }
  catch (error) {
    requestProblems.value = [messageOf(error)]
  }
  finally {
    requestsLoading.value = false
  }
}
