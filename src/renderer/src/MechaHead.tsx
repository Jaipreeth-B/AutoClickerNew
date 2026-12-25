import type { ReactNode } from 'react'

/** The machine in the middle of the gauge. Its visor shows the state; see `.mecha` in the styles. */
export function MechaHead(): ReactNode {
  return (
    <svg className="mecha" viewBox="0 0 240 220" aria-hidden="true">
      <defs>
        <linearGradient id="armor-light" gradientUnits="userSpaceOnUse" x1="60" y1="40" x2="110" y2="200">
          <stop offset="0" stopColor="#effcff" />
          <stop offset="1" stopColor="#62cdfb" />
        </linearGradient>
        <linearGradient id="armor-deep" gradientUnits="userSpaceOnUse" x1="180" y1="40" x2="130" y2="200">
          <stop offset="0" stopColor="#8fd8fb" />
          <stop offset="1" stopColor="#2f6fd6" />
        </linearGradient>
        <linearGradient id="armor-energy" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5cf0ff" />
          <stop offset="1" stopColor="#3f7dff" />
        </linearGradient>
      </defs>
      <g className="plate-dark">
        <path d="M46 18 L60 84 L52 108 L36 92 Z" />
        <path d="M194 18 L180 84 L188 108 L204 92 Z" />
        <path d="M66 100 L174 100 L168 176 L140 204 L100 204 L72 176 Z" />
      </g>
      <path className="plate-light" d="M120 40 L92 46 L66 74 L58 112 L120 122 Z" />
      <path className="plate-mid" d="M120 40 L148 46 L174 74 L182 112 L120 122 Z" />
      <path className="line" d="M92 46 L98 84 L120 92 L142 84 L148 46 M66 74 L98 84 M174 74 L142 84" />
      <path className="plate-hot" d="M120 8 L133 58 L120 78 L107 58 Z" />
      <path className="plate-deep" d="M56 104 L120 122 L184 104 L178 124 L166 146 L128 152 L120 144 L112 152 L74 146 L62 124 Z" />
      <g className="visor">
        <path d="M68 118 L112 130 L108 144 L78 139 Z" />
        <path d="M172 118 L128 130 L132 144 L162 139 Z" />
      </g>
      <path className="plate-light" d="M58 128 L74 150 L104 156 L98 196 L76 180 L62 156 Z" />
      <path className="plate-mid" d="M182 128 L166 150 L136 156 L142 196 L164 180 L178 156 Z" />
      <path className="plate-steel" d="M108 156 L120 148 L132 156 L136 194 L120 202 L104 194 Z" />
      <path className="line" d="M109 168 L131 168 M108 177 L132 177 M107 186 L133 186" />
      <path className="plate-hot" d="M102 199 L120 207 L138 199 L132 216 L108 216 Z" />
      <path className="plate-steel" d="M44 104 L60 100 L64 132 L50 140 L42 126 Z" />
      <path className="plate-steel" d="M196 104 L180 100 L176 132 L190 140 L198 126 Z" />
    </svg>
  )
}
