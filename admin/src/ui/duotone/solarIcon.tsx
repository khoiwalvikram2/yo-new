import { DuoIcon, type DuoIconProps } from './DuoIcon'
import type { SolarName } from './solarData'

type IconComponent = (props: Omit<DuoIconProps, 'name'>) => JSX.Element
const made = new Map<SolarName, IconComponent>()

/** One stable component per icon, for code that takes an icon component (the sidebar's rows, Tabler's shape). */
export function solarIcon(name: SolarName): IconComponent {
  let Icon = made.get(name)
  if (!Icon) {
    Icon = (props) => <DuoIcon name={name} {...props} />
    Object.assign(Icon, { displayName: `Solar(${name})` })
    made.set(name, Icon)
  }
  return Icon
}
