import { cn } from "@cloudflare/kumo";
import { type ForwardRefExoticComponent, forwardRef, type ReactNode, type RefAttributes, type SVGAttributes } from "react";
import type { IconComponent } from "reicon-react/createIcon";
import AlertTriangle from "reicon-react/icons/AlertTriangle";
import AlignLeft from "reicon-react/icons/AlignLeft";
import AlignRight from "reicon-react/icons/AlignRight";
import AngleDown from "reicon-react/icons/AngleDown";
import AngleRight from "reicon-react/icons/AngleRight";
import AngleUp from "reicon-react/icons/AngleUp";
import ArchiveDown from "reicon-react/icons/ArchiveDown";
import ArchiveUp from "reicon-react/icons/ArchiveUp";
import ArrowDown from "reicon-react/icons/ArrowDown";
import ArrowLeft from "reicon-react/icons/ArrowLeft";
import Backward5Seconds from "reicon-react/icons/Backward5Seconds";
import Blur from "reicon-react/icons/Blur";
import BookmarkAdd from "reicon-react/icons/BookmarkAdd";
import BookOpen from "reicon-react/icons/BookOpen";
import Cc from "reicon-react/icons/Cc";
import ChartSquare from "reicon-react/icons/ChartSquare";
import Check from "reicon-react/icons/Check";
import CheckCircle from "reicon-react/icons/CheckCircle";
import Clock from "reicon-react/icons/Clock2";
import Copy from "reicon-react/icons/Copy3";
import Crosshairs from "reicon-react/icons/Crosshairs";
import DesktopArrowDown from "reicon-react/icons/DesktopArrowDown";
import DocText from "reicon-react/icons/DocText";
import ExportUp from "reicon-react/icons/Export3";
import ExportOut from "reicon-react/icons/Export5";
import Eye from "reicon-react/icons/Eye";
import EyeSlash from "reicon-react/icons/EyeSlash";
import FileContent from "reicon-react/icons/FileContent";
import Film from "reicon-react/icons/Film";
import Forward5Seconds from "reicon-react/icons/Forward5Seconds";
import GallerySlash from "reicon-react/icons/GallerySlash";
import Gauge from "reicon-react/icons/Gauge";
import Gift from "reicon-react/icons/Gift2";
import Github from "reicon-react/icons/Github";
import Globe from "reicon-react/icons/Globe";
import Grid from "reicon-react/icons/Grid2";
import Headphones from "reicon-react/icons/Headphones3";
import History from "reicon-react/icons/History";
import Image from "reicon-react/icons/Image";
import InfoCircle from "reicon-react/icons/InfoCircle";
import Key from "reicon-react/icons/Key2";
import Keyboard from "reicon-react/icons/Keyboard";
import Language from "reicon-react/icons/Language";
import Layers from "reicon-react/icons/Layers2";
import Mask from "reicon-react/icons/Mask3";
import FourDots from "reicon-react/icons/Menu4";
import MicrophoneSlash from "reicon-react/icons/MicrophoneSlash";
import Minimize from "reicon-react/icons/Minimize";
import Minus from "reicon-react/icons/Minus";
import Moon from "reicon-react/icons/Moon";
import MoreH from "reicon-react/icons/MoreH";
import Paintbucket from "reicon-react/icons/Paintbucket";
import Palette from "reicon-react/icons/Palette2";
import Pause from "reicon-react/icons/Pause";
import Pen from "reicon-react/icons/Pen";
import Play from "reicon-react/icons/Play";
import Plus from "reicon-react/icons/Plus";
import Redo from "reicon-react/icons/Redo3";
import Refresh from "reicon-react/icons/Refresh2";
import RowVertical from "reicon-react/icons/RowVertical";
import Scissor from "reicon-react/icons/Scissor";
import Search from "reicon-react/icons/Search4";
import SearchMinus from "reicon-react/icons/SearchMinus4";
import SearchPlus from "reicon-react/icons/SearchPlus4";
import SkipNext from "reicon-react/icons/SkipNext";
import SkipPrev from "reicon-react/icons/SkipPrev";
import Soundwave from "reicon-react/icons/Soundwave";
import Star from "reicon-react/icons/Star";
import Subtitles from "reicon-react/icons/Subtitles";
import Sun from "reicon-react/icons/Sun";
import Text from "reicon-react/icons/Text";
import TextalignCenter from "reicon-react/icons/TextalignCenter";
import TextalignLeft from "reicon-react/icons/TextalignLeft";
import TextalignRight from "reicon-react/icons/TextalignRight";
import TextHighlight from "reicon-react/icons/TextHighlight";
import TextSquare from "reicon-react/icons/TextSquare";
import Timer from "reicon-react/icons/Timer2";
import Trash from "reicon-react/icons/Trash2";
import Undo from "reicon-react/icons/Undo3";
import Upload from "reicon-react/icons/Upload2";
import Video from "reicon-react/icons/Video";
import VideoSquare from "reicon-react/icons/VideoSquare";
import VolumeHigh from "reicon-react/icons/VolumeHigh";
import VolumeSlash from "reicon-react/icons/VolumeSlash";
import Xmark from "reicon-react/icons/Xmark";
import type { Layer } from "../scene/scene.ts";

interface AppIconProps extends Omit<SVGAttributes<SVGSVGElement>, "color"> {
  size?: number | string;
  /** For what is on, chosen or the main thing to press. */
  filled?: boolean;
}
export type AppIcon = ForwardRefExoticComponent<AppIconProps & RefAttributes<SVGSVGElement>>;

/**
 * All icons of the app, from Reicon (reicon.dev), by what they stand for. They are as large as the text beside them, and
 * silent: what a button does is in its name.
 */
const icon = (Icon: IconComponent, { turned, solid = false }: { turned?: string; /** As an outline, it would be something else: lines instead of dots. */ solid?: boolean } = {}): AppIcon =>
  forwardRef(function AppIcon({ size = "1.15em", filled = solid, className, ...props }, ref) {
    return <Icon ref={ref} size={size} weight={filled ? "Filled" : "Outline"} aria-hidden className={cn("shrink-0", turned, className)} {...props} />;
  });

export const AlignCenterIcon = icon(TextalignCenter);
export const AlignLeftIcon = icon(TextalignLeft);
export const AlignRightIcon = icon(TextalignRight);
export const AudioIcon = icon(Soundwave);
export const Back5Icon = icon(Backward5Seconds);
export const BackIcon = icon(ArrowLeft);
export const BackupIcon = icon(ArchiveDown);
export const BookIcon = icon(BookOpen);
export const BookmarkIcon = icon(BookmarkAdd);
export const CaptionsIcon = icon(Cc);
export const CaretDownIcon = icon(AngleDown);
export const CaretRightIcon = icon(AngleRight);
export const CaretUpIcon = icon(AngleUp);
export const ChartIcon = icon(ChartSquare);
export const CheckCircleIcon = icon(CheckCircle);
export const CheckIcon = icon(Check);
export const ClockIcon = icon(Clock);
export const CloseIcon = icon(Xmark);
export const CopyIcon = icon(Copy);
export const DownIcon = icon(ArrowDown);
export const EditIcon = icon(Pen);
export const ExportIcon = icon(ExportUp);
export const ExternalIcon = icon(ExportOut);
export const EyeIcon = icon(Eye);
export const EyeSlashIcon = icon(EyeSlash);
export const FadeIcon = icon(Blur);
export const FillIcon = icon(Paintbucket);
export const FilmIcon = icon(Film);
export const Forward5Icon = icon(Forward5Seconds);
export const GaugeIcon = icon(Gauge);
export const GithubIcon = icon(Github);
export const GlobeIcon = icon(Globe);
export const GridIcon = icon(Grid);
/** What can be dragged. */
export const GripIcon = icon(FourDots, { solid: true });
export const HearIcon = icon(Headphones);
export const HighlightIcon = icon(TextHighlight);
export const HistoryIcon = icon(History);
export const ImageIcon = icon(Image);
export const ImageMissingIcon = icon(GallerySlash);
export const InfoIcon = icon(InfoCircle);
export const InstallIcon = icon(DesktopArrowDown);
export const KeyIcon = icon(Key);
export const KeyboardIcon = icon(Keyboard);
export const LayersIcon = icon(Layers);
/** Two into one: its arrows point at each other, from above and below. */
export const MergeIcon = icon(Minimize, { turned: "-rotate-45" });
export const MinusIcon = icon(Minus);
export const MoonIcon = icon(Moon);
export const MoreIcon = icon(MoreH, { solid: true });
export const NewsIcon = icon(Gift);
export const NoSpeechIcon = icon(MicrophoneSlash);
export const PaletteIcon = icon(Palette);
export const PauseIcon = icon(Pause);
export const PlayIcon = icon(Play);
export const PlayheadIcon = icon(Crosshairs);
export const PlusIcon = icon(Plus);
export const RecordingIcon = icon(VideoSquare);
export const RedoIcon = icon(Redo);
export const RefreshIcon = icon(Refresh);
/** Written from the right, as Arabic is. */
export const RightToLeftIcon = icon(TextalignRight);
export const RestoreIcon = icon(ArchiveUp);
export const RowsIcon = icon(RowVertical);
export const ScissorsIcon = icon(Scissor);
export const SearchIcon = icon(Search);
export const ShadeIcon = icon(Mask);
export const SkipNextIcon = icon(SkipNext);
export const SkipPreviousIcon = icon(SkipPrev);
export const StarIcon = icon(Star);
export const SubtitlesIcon = icon(Subtitles);
export const SunIcon = icon(Sun);
export const TextBoxIcon = icon(TextSquare);
export const TextFileIcon = icon(FileContent);
export const TextIcon = icon(Text);
export const TimerIcon = icon(Timer);
export const TranslateIcon = icon(Language);
export const TrashIcon = icon(Trash);
export const TrimEndIcon = icon(AlignRight);
export const TrimStartIcon = icon(AlignLeft);
export const UndoIcon = icon(Undo);
export const UploadIcon = icon(Upload);
export const VideoIcon = icon(Video);
export const VolumeIcon = icon(VolumeHigh);
export const VolumeOffIcon = icon(VolumeSlash);
export const WarningIcon = icon(AlertTriangle);
export const WordIcon = icon(DocText);
export const ZoomInIcon = icon(SearchPlus);
export const ZoomOutIcon = icon(SearchMinus);

/** What a layer is. */
export const KIND_ICONS: Record<Layer["kind"], AppIcon> = { recording: RecordingIcon, image: ImageIcon, video: FilmIcon, shade: ShadeIcon, text: TextIcon };

const LAYER = "grid place-items-center [grid-area:1/1] transition-[opacity,filter,scale] duration-300 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:scale-100 motion-reduce:blur-[0px]";
const SHOWN = "scale-100 opacity-100 blur-[0px]";
const HIDDEN = "scale-[0.25] opacity-0 blur-[4px]";

/** Two icons in one place, the second instead of the first when `swapped`. One turns into the other, as they mean the same thing in two states. */
export function IconSwap({ swapped, from, to }: { swapped: boolean; from: ReactNode; to: ReactNode }) {
  return (
    <span className="grid shrink-0" aria-hidden>
      <span data-swap className={cn(LAYER, swapped ? HIDDEN : SHOWN)}>
        {from}
      </span>
      <span data-swap className={cn(LAYER, swapped ? SHOWN : HIDDEN)}>
        {to}
      </span>
    </span>
  );
}
