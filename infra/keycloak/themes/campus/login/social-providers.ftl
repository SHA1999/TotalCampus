<#-- Replaces Keycloak's list of other sign-in services. The only one is our page for students and
     parents, so it gets a heading and a button of its own. -->
<#macro show social>
  <#list social.providers as p>
    <div class="campus-family">
      <h2>${msg("familyTitle")}</h2>
      <p>${msg("familyCopy")}</p>
      <a data-once-link data-disabled-class="${properties.kcFormSocialAccountListButtonDisabledClass!}" id="social-${p.alias}"
         class="pf-v5-c-button pf-m-secondary pf-m-block" href="${p.loginUrl}">${msg("familyButton")}</a>
    </div>
  </#list>
</#macro>
