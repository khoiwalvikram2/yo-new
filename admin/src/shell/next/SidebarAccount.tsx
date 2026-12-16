import { forwardRef, useState, type ButtonHTMLAttributes } from 'react'
import { IconKey, IconLogout } from '@tabler/icons-react'
import { ChangePasswordModal } from '@/shared/ui/ChangePasswordModal'
import { initialsOf } from '@/ui/components/initials'
import { Menu, MenuItem, MenuSeparator } from '@/ui/components/Menu'
import { environmentLabel } from './environmentLabel'
import { ThemeToggle } from '../topbar/ThemeToggle'
import { useIstClock } from '../topbar/useIstClock'
import { useLogout } from '../topbar/useLogout'
import { useTopbarRoles } from '../topbar/useTopbarRoles'
import styles from './SidebarParts.module.css'

interface WhoProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  name: string
  role: string
}

/** The account itself: avatar with a presence dot, the name, and the IST time and environment under it. */
const Who = forwardRef<HTMLButtonElement, WhoProps>(function Who({ name, role, ...rest }, ref) {
  const { time } = useIstClock()
  const environment = environmentLabel(import.meta.env.MODE)
  return (
    <button ref={ref} type="button" className={styles.who} aria-label={`${name}, ${role}. Account menu.`} {...rest}>
      <span className={styles.avatar} aria-hidden="true">
        {initialsOf(name, '?')}
        <span className={styles.presence} />
      </span>
      <span className={styles.whoText}>
        <b>{name}</b>
        <span>{environment ? `${time} · ${environment}` : time}</span>
      </span>
    </button>
  )
})

/**
 * The account row at the bottom of the sidebar (spec 5.7): the profile menu (Change Password, Sign out, as the
 * old topbar's) and the appearance toggle. There is no shift data, so the second line shows the IST clock and
 * the environment, which sat in the old panel footer.
 */
export function SidebarAccount() {
  const roles = useTopbarRoles()
  const logout = useLogout()
  const [changingPassword, setChangingPassword] = useState(false)

  return (
    <div className={styles.foot}>
      <Menu placement="top-start" trigger={<Who name={roles.userName} role={roles.userRole} />}>
        {/* the menu hands focus back to its trigger first; the modal then remembers the trigger */}
        <MenuItem icon={<IconKey size={15} stroke={1.75} />} onSelect={() => window.setTimeout(() => setChangingPassword(true), 0)}>
          Change password
        </MenuItem>
        <MenuSeparator />
        <MenuItem icon={<IconLogout size={15} stroke={1.75} />} onSelect={() => void logout()}>
          Sign out
        </MenuItem>
      </Menu>
      <ThemeToggle />
      <ChangePasswordModal open={changingPassword} onClose={() => setChangingPassword(false)} />
    </div>
  )
}
