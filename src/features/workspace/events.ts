import { create } from 'zustand'

export const useWorkspace = create<{ taskId: string | null }>(() => ({ taskId: null }))
export const openTask = (taskId: string) => useWorkspace.setState({ taskId })
export const closeTask = () => useWorkspace.setState({ taskId: null })
