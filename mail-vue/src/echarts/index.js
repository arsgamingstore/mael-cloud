
import * as echarts from 'echarts/core';

import { BarChart,PieChart,LineChart,GaugeChart} from 'echarts/charts';
// Import komponen title, tooltip, grid/cartesian, dataset, dan data transform bawaan; semua komponen suffix-nya Component
import {
    TooltipComponent,
    GridComponent,
} from 'echarts/components';
// Fitur kayak auto layout label, animasi transisi global, dll.
// Import renderer Canvas; ingat, import CanvasRenderer atau SVGRenderer itu wajib.
import { CanvasRenderer } from 'echarts/renderers';
import { LegendComponent } from 'echarts/components';
// Daftarin komponen yang dibutuhin
echarts.use([
    GaugeChart,
    LegendComponent,
    PieChart,
    TooltipComponent,
    GridComponent,
    BarChart,
    LineChart,
    CanvasRenderer
]);

export default echarts