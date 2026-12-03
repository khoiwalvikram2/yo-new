import { createContext } from 'react'

/** Which fields a form marks: required ones with an asterisk (today), or optional ones with the word. */
export type FormMarks = 'required' | 'optional'

export const FormMarksContext = createContext<FormMarks>('required')
