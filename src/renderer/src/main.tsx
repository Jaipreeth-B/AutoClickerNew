import { createRoot } from 'react-dom/client'
import { App } from './App'
import '@fontsource/chakra-petch/latin-500.css'
import '@fontsource/chakra-petch/latin-600.css'
import '@fontsource/chakra-petch/latin-700.css'
import './style.css'

createRoot(document.getElementById('root')!).render(<App />)
