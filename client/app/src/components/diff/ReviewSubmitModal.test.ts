import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { mockPendingReview, mockPendingThread } from '../../../test/fixtures/mock-reviews'
import { i18n } from '../../i18n'
import { createMockReviewsStore } from '../../stores/mock-diffs-store'
import ReviewSubmitModal from './ReviewSubmitModal.vue'

let wrapper: ReturnType<typeof mount> | undefined
afterEach(() => wrapper?.unmount())

function button(label: string) {
  return [...document.body.querySelectorAll('button')].find(button => button.textContent?.trim() === label)!
}

/** Tabs switch on mouse down, not on click. */
function choose(label: string) {
  button(label).dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))
}

async function mountModal(authorLogin?: string, viewerLogin = 'octocat') {
  const reviews = createMockReviewsStore({ viewerLogin, pendingReview: mockPendingReview, threads: [mockPendingThread()] })
  wrapper = mount(ReviewSubmitModal, {
    props: { open: true, reviews, authorLogin },
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
  await flushPromises()
  return reviews
}

describe('reviewSubmitModal', () => {
  it.each(['Comment', 'Approve', 'Request changes'])('keeps %s selected after a second click', async (label) => {
    await mountModal('someone-else')
    choose(label)
    await wrapper!.vm.$nextTick()
    expect(button(label).getAttribute('data-state')).toBe('active')
    choose(label)
    await wrapper!.vm.$nextTick()
    expect(button(label).getAttribute('data-state')).toBe('active')
    expect(document.body.querySelectorAll('[role="tab"][data-state="active"]')).toHaveLength(1)
  })

  it('only allows comments on the viewer’s own PR, regardless of login case', async () => {
    const reviews = await mountModal('OctoCat')
    expect(button('Approve').disabled).toBe(true)
    expect(button('Request changes').disabled).toBe(true)
    expect(button('Comment').disabled).toBe(false)
    expect(document.body.textContent).toContain('You cannot approve or request changes on your own pull requests.')

    await new DOMWrapper(document.body.querySelector('textarea')!).setValue('Added a note.')
    button('Submit').click()
    await flushPromises()
    expect(reviews.pendingReview).toBeUndefined()
    expect(reviews.pendingCommentCount).toBe(0)
    expect(wrapper!.emitted('update:open')).toEqual([[false]])
  })

  it.each(['someone-else', undefined])('allows all verdicts when the author is %s', async (author) => {
    await mountModal(author)
    expect(button('Approve').disabled).toBe(false)
    expect(button('Request changes').disabled).toBe(false)
    expect(document.body.textContent).not.toContain('You cannot approve or request changes on your own pull requests.')
  })

  it('returns to Comment if the viewer is identified as the PR author', async () => {
    const reviews = await mountModal('someone-else')
    choose('Approve')
    await wrapper!.vm.$nextTick()
    expect(button('Approve').getAttribute('data-state')).toBe('active')

    await wrapper!.setProps({ authorLogin: reviews.viewerLogin })
    expect(button('Approve').disabled).toBe(true)
    expect(button('Comment').getAttribute('data-state')).toBe('active')
  })
})
