package com.tapawayarrows.game;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UnityAdsPlugin.class);
        super.onCreate(savedInstanceState);
        UnityAdsPlugin.ensureSdkInitialized(
            getApplicationContext(),
            UnityAdsPlugin.DEFAULT_GAME_ID,
            UnityAdsPlugin.isDebugBuild(getApplicationContext())
        );
    }
}
