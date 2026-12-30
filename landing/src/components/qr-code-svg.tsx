import { createMemo } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'
import { encodeQR } from 'qr'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface QrCodeSvgProps {
  readonly label: string
  readonly size?: number
  readonly style?: StyleXStyles
  readonly value: string
}

export function QrCodeSvg(props: QrCodeSvgProps) {
  const code = createMemo(() => {
    const rows = encodeQR(props.value, 'raw', { border: 4 })
    let path = ''

    for (const [y, row] of rows.entries()) {
      for (const [x, dark] of row.entries()) {
        if (dark) {
          path += `M${x} ${y}h1v1h-1z`
        }
      }
    }

    return { path, width: rows.length }
  })
  const size = () => {
    return props.size ?? 132
  }
  const modules = () => {
    // Native Conduit centers whole-pixel modules in the available space.
    return Math.floor(size() / code().width) * code().width || size()
  }

  return (
    <svg
      aria-label={props.label}
      height={size()}
      role="img"
      viewBox={`0 0 ${size()} ${size()}`}
      width={size()}
      {...attrs(styles.paper, props.style)}
    >
      <svg
        height={modules()}
        width={modules()}
        x={(size() - modules()) / 2}
        y={(size() - modules()) / 2}
        viewBox={`0 0 ${code().width} ${code().width}`}
      >
        <path d={code().path} fill="#0b1b28" shape-rendering="crispEdges" />
      </svg>
    </svg>
  )
}

const styles = create({
  paper: {
    backgroundColor: '#f6f8f4',
    borderRadius: 12,
    boxShadow: '0 3px 12px rgb(1 8 14 / 40%)',
    flexShrink: 0,
  },
})
