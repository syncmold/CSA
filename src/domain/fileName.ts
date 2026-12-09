/** A downloaded file's name with the characters Windows does not allow in one (\ / : * ? " < > |) turned into 「_」. */
export const safeFileName = (name: string) => name.replace(/[\\/:*?"<>|]/g, '_')
