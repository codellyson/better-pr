import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import GithubAvatar from './GithubAvatar.vue'

describe('github avatar source', () => {
  it('uses the avatar URL returned by GitHub for bot accounts', () => {
    const avatarUrl = 'https://avatars.githubusercontent.com/in/1144995?v=4'
    const wrapper = mount(GithubAvatar, {
      props: { login: 'chatgpt-codex-connector[bot]', avatarUrl, size: 18 },
      global: { plugins: [i18n] },
    })

    expect(wrapper.find('img').attributes('src')).toBe(avatarUrl)
  })

  it('never guesses a GitHub avatar from a login alone', () => {
    const wrapper = mount(GithubAvatar, {
      props: { login: 'ada', size: 18 },
      global: { plugins: [i18n] },
    })

    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.text()).toBe('A')
  })

  it('keeps a fixed-size accessible placeholder when the image fails', async () => {
    const wrapper = mount(GithubAvatar, {
      props: { login: 'chatgpt-codex-connector[bot]', avatarUrl: 'https://example.com/broken.png', size: 18 },
      global: { plugins: [i18n] },
    })

    await wrapper.find('img').trigger('error')

    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.attributes('role')).toBe('img')
    expect(wrapper.attributes('aria-label')).toContain('chatgpt-codex-connector[bot]')
    expect(wrapper.attributes('style')).toContain('width: 18px')
    expect(wrapper.attributes('style')).toContain('height: 18px')
    expect(wrapper.text()).toBe('C')

    await wrapper.setProps({ avatarUrl: 'https://avatars.githubusercontent.com/in/1144995?v=4' })
    expect(wrapper.find('img').exists()).toBe(true)
  })
})
