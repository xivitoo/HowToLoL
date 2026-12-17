// Entry of the in-game widget window: lightweight shell with language and tooltip only;
// all resolved champion, item, and spell data is streamed from the main window.
import { createRoot } from 'react-dom/client';
import '../styles/base.css';
import '../styles/components.css';
import '../styles/overlay.css';
import { WidgetApp } from '../features/widget/index.ts';
import { ServiceRegistry, ServicesProvider } from '../shared/hooks/services.tsx';
import { I18nService } from '../shared/i18n/I18nService.ts';
import { TooltipController } from '../shared/ui/overlays/TooltipController.ts';

const registry = new ServiceRegistry();
registry.add(I18nService, new I18nService());
registry.add(TooltipController, new TooltipController());

const root = document.getElementById('root');
if (root) createRoot(root).render(<ServicesProvider registry={registry}><WidgetApp /></ServicesProvider>);
