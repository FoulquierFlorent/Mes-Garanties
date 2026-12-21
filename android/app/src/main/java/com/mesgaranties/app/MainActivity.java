package com.mesgaranties.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(MesGarantiesPlayBillingPlugin.class);
        registerPlugin(PushSetupPlugin.class);
        super.onCreate(state);
    }
}
