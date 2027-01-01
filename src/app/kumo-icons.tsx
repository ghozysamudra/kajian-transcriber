import { createContext } from "react";
import type { IconComponent, IconProps } from "reicon-react/createIcon";
import AlertCircle from "reicon-react/icons/AlertCircle";
import AngleDown from "reicon-react/icons/AngleDown";
import AngleLeft from "reicon-react/icons/AngleLeft";
import AngleRight from "reicon-react/icons/AngleRight";
import AnglesLeft from "reicon-react/icons/AnglesLeft2";
import AnglesRight from "reicon-react/icons/AnglesRight2";
import AngleUp from "reicon-react/icons/AngleUp";
import ArrowRight from "reicon-react/icons/ArrowRight";
import Check from "reicon-react/icons/Check";
import ChevronExpandY from "reicon-react/icons/ChevronExpandY";
import Copy from "reicon-react/icons/Copy3";
import Export from "reicon-react/icons/Export5";
import EyeOpen from "reicon-react/icons/Eye";
import EyeClosed from "reicon-react/icons/EyeSlash";
import Globe from "reicon-react/icons/Globe";
import InfoCircle from "reicon-react/icons/InfoCircle";
import Minus from "reicon-react/icons/Minus";
import Refresh from "reicon-react/icons/Refresh2";
import Search from "reicon-react/icons/Search4";
import Xmark from "reicon-react/icons/Xmark";

/**
 * The icons that Kumo draws by itself, in selects, menus, checkboxes and messages. It asks Phosphor for them, by these
 * names; vite.config.ts gives it these instead, so that all icons come from one set. The build fails if Kumo ever asks for
 * one that isn't here.
 */
const icon = (Icon: IconComponent) =>
  function KumoIcon({ size = "1em", weight, ...props }: Omit<IconProps, "weight"> & { weight?: string }) {
    return <Icon size={size} weight={weight === "fill" ? "Filled" : "Outline"} strokeWidth={weight === "bold" ? 2.5 : undefined} aria-hidden {...props} />;
  };

export const ArrowRightIcon = icon(ArrowRight);
export const ArrowSquareOutIcon = icon(Export);
export const ArrowsClockwise = icon(Refresh);
export const CaretDoubleLeftIcon = icon(AnglesLeft);
export const CaretDoubleRightIcon = icon(AnglesRight);
export const CaretDownIcon = icon(AngleDown);
export const CaretLeftIcon = icon(AngleLeft);
export const CaretRightIcon = icon(AngleRight);
export const CaretUpDownIcon = icon(ChevronExpandY);
export const CaretUpIcon = icon(AngleUp);
export const CheckIcon = icon(Check);
export const CopyIcon = icon(Copy);
export const CopySimpleIcon = CopyIcon;
export const Eye = icon(EyeOpen);
export const EyeIcon = Eye;
export const EyeSlash = icon(EyeClosed);
export const EyeSlashIcon = EyeSlash;
export const GlobeHemisphereWestIcon = icon(Globe);
export const Info = icon(InfoCircle);
export const MagnifyingGlassIcon = icon(Search);
export const MinusIcon = icon(Minus);
export const WarningCircleIcon = icon(AlertCircle);
export const X = icon(Xmark);
export const XIcon = X;
/** Sizes of the icons in a menu bar, which the app has none of. */
export const IconContext = createContext({});
