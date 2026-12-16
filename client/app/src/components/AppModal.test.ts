import { flushPromises, mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { i18n } from '../i18n'
import AppModal from './AppModal.vue'

it('opens as a titled dialog and closes from its button', async () => {
  const wrapper = mount(AppModal, {
    props: { open: true, title: 'Settings' },
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
  await flushPromises()
  const dialog = document.body.querySelector('[role="dialog"]')!
  expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Settings')
  dialog.querySelector('button')!.click()
  await wrapper.vm.$nextTick()
  expect(wrapper.emitted('update:open')).toEqual([[false]])
  wrapper.unmount()
})
