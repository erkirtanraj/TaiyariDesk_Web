import {
  Award,
  BookOpen,
  ClipboardCheck,
  Compass,
  FileText,
  GraduationCap,
  Home,
  Landmark,
  Layers,
  Newspaper,
  PhoneCall,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Target,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { NavIconKey } from '../lib/navConfig';

const ICON_COMPONENTS: Record<Exclude<NavIconKey, 'none'>, LucideIcon> = {
  'graduation-cap': GraduationCap,
  'clipboard-check': ClipboardCheck,
  'shopping-bag': ShoppingBag,
  'book-open': BookOpen,
  'phone-call': PhoneCall,
  home: Home,
  newspaper: Newspaper,
  award: Award,
  compass: Compass,
  landmark: Landmark,
  'shield-check': ShieldCheck,
  sparkles: Sparkles,
  layers: Layers,
  target: Target,
  trophy: Trophy,
  'file-text': FileText,
  users: Users,
  star: Star,
};

interface NavIconProps {
  name: NavIconKey;
  className?: string;
}

export function NavIcon({ name, className = 'w-4 h-4' }: NavIconProps) {
  if (name === 'none') return null;
  const Icon = ICON_COMPONENTS[name] || BookOpen;
  return <Icon className={className} aria-hidden="true" />;
}
