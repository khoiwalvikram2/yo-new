import { cloneElement, useCallback, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import {
  FloatingFocusManager,
  FloatingPortal,
  arrow as arrowMiddleware,
  autoUpdate,
  flip,
  offset,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useMergeRefs,
  useRole,
  type Placement,
} from '@floating-ui/react'
import clsx from 'clsx'
import { getFloatingTheme, type FloatingTrigger } from './floating'
import { Sheet } from './Sheet'
import { sheetTitleFor, usePhonePresentation } from './usePhonePresentation'
import styles from './Popover.module.css'

export interface PopoverRenderApi {
  close: () => void
}

export interface PopoverProps {
  /** Exactly one element that forwards its ref and spreads props (kit Button / IconButton, or a native element). */
  trigger: FloatingTrigger
  children: ReactNode | ((api: PopoverRenderApi) => ReactNode)
  /** Controlled open state. Omit for uncontrolled. With it, pass onOpenChange or nothing can change `open`. */
  open?: boolean
  /** Called on every open/close request: trigger click, Esc, outside press, focus leaving, close(). */
  onOpenChange?: (open: boolean) => void
  /** @default 'bottom-end' */
  placement?: Placement
  /** aria-label of the dialog when it has no visible heading (Filters popover, T47); the sheet's title on a phone. */
  label?: string
  /** id of a visible heading inside the popover; wins over `label` (bells T39, wallets T41). */
  labelledBy?: string
  /** Extra class on the surface (T41). */
  className?: string
  /** Points an arrow at the trigger, for a popover that explains one thing (help, a player peek). @default false */
  arrow?: boolean
}

/**
 * Click-opened, non-modal dialog. Flips and shifts at viewport edges (it never leaves the window), closes on Esc and outside press,
 * returns focus to the trigger when it closes. Portaled to <body> with the trigger region's data-theme.
 * On a phone it opens as a Sheet instead, titled by `label` (else the trigger's name).
 */
export function Popover({
  trigger,
  children,
  open: controlledOpen,
  onOpenChange,
  placement = 'bottom-end',
  label,
  labelledBy,
  className,
  arrow = false,
}: PopoverProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : uncontrolledOpen
  const phone = usePhonePresentation()
  const arrowRef = useRef<HTMLSpanElement>(null)

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledOpen(next)
      onOpenChange?.(next)
    },
    [isControlled, onOpenChange],
  )

  const { refs, floatingStyles, context, placement: resolved, middlewareData } = useFloating<HTMLElement>({
    open,
    onOpenChange: setOpen,
    placement,
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    /* flip picks the side with more room; shift then keeps the surface inside the window on BOTH axes. On the
       cross axis that can lay a tall popover over its own trigger, which is the lesser evil: without it a
       popover taller than the room on either side (the period panel under a button halfway down a short
       screen) ran off the top of the window with its first rows out of reach. The arrow's padding keeps it
       off the surface's rounded corners when shift() slides the surface along. */
    middleware: [
      offset(arrow ? 10 : 6),
      flip({ padding: 8 }),
      shift({ padding: 8, crossAxis: true }),
      arrow && arrowMiddleware({ element: arrowRef, padding: 16 }),
    ],
  })

  const click = useClick(context)
  // On a phone the sheet dismisses itself (Done, Escape, the scrim).
  const dismiss = useDismiss(context, { enabled: !phone })
  const role = useRole(context, { role: 'dialog' })
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role])

  const triggerRef = useMergeRefs([refs.setReference, trigger.ref])
  const close = useCallback(() => setOpen(false), [setOpen])
  const theme = getFloatingTheme(context.elements.domReference)
  const content = typeof children === 'function' ? children({ close }) : children

  return (
    <>
      {cloneElement(
        trigger,
        getReferenceProps({
          ...trigger.props,
          ref: triggerRef,
          onClick: (event: MouseEvent<HTMLElement>) => {
            trigger.props.onClick?.(event)
            // Safari does not focus a pressed button, and the sheet gives focus back to what held it as it opened.
            if (phone) event.currentTarget.focus()
          },
        }),
      )}
      {open && phone ? (
        <Sheet open title={label ?? sheetTitleFor(context.elements.domReference)} onOpenChange={setOpen}>
          {content}
        </Sheet>
      ) : null}
      {open && !phone ? (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false} initialFocus={0} returnFocus>
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              className={clsx(styles.popover, className)}
              data-theme={theme}
              {...getFloatingProps({
                'aria-label': labelledBy ? undefined : label,
                'aria-labelledby': labelledBy,
              })}
            >
              {content}
              {arrow ? (
                <span
                  ref={arrowRef}
                  className={styles.arrow}
                  data-side={resolved.split('-')[0]}
                  style={{ left: middlewareData.arrow?.x ?? '', top: middlewareData.arrow?.y ?? '' }}
                  aria-hidden="true"
                />
              ) : null}
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      ) : null}
    </>
  )
}
